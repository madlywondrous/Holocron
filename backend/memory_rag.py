"""
backend/memory_rag.py

Persistent SQLite-backed Cross-Chat Memory, Hybrid RAG Document Indexer,
and Context Window Compactor for Holocron.

Ported and unified from Example/odysseus-dev:
- src/memory.py (MemoryManager, inline commands, category-boosted Jaccard retrieval)
- services/memory/memory_extractor.py (automatic durable fact extraction & deduplication)
- src/rag_vector.py (sentence-boundary chunking & 70% vector + 30% keyword hybrid search)
- src/context_compactor.py (context budget calculation & conversation summary compaction)
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
import sqlite3
import threading
import time
import uuid
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from backend.models_catalog import estimate_text_tokens, get_model_specs

DATA_DIR = Path(os.environ.get("HOLOCRON_DATA_DIR") or (Path(__file__).resolve().parent / "data"))
DB_PATH = DATA_DIR / "holocron.db"

_DB_LOCK = threading.Lock()

STOP_WORDS = {
    "a", "an", "the", "and", "or", "but", "if", "then", "else", "when",
    "at", "by", "for", "with", "about", "against", "between", "into",
    "through", "during", "before", "after", "above", "below", "to", "from",
    "up", "down", "in", "out", "on", "off", "over", "under", "again",
    "further", "once", "here", "there", "all", "any", "both", "each",
    "few", "more", "most", "other", "some", "such", "no", "nor", "not",
    "only", "own", "same", "so", "than", "too", "very", "can", "will",
    "just", "should", "now", "is", "are", "was", "were", "be", "been",
    "being", "have", "has", "had", "do", "does", "did", "of", "it", "its",
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def tokenize(text: str) -> List[str]:
    if not text:
        return []
    words = re.findall(r"[a-zA-Z0-9_+#.-]{2,}", text.lower())
    return [w.strip(".,!?;:\"'()[]{}") for w in words if w.strip(".,!?;:\"'()[]{}")]


def build_feature_vector(text: str) -> Dict[str, float]:
    """
    Build a normalized sparse embedding combining word stems and character 3-grams
    for fast, dependency-free semantic + lexical cosine similarity.
    """
    tokens = [t for t in tokenize(text) if t not in STOP_WORDS]
    if not tokens:
        tokens = tokenize(text)
    counts: Counter[str] = Counter()
    for tok in tokens:
        counts[f"w:{tok}"] += 2.0
        if len(tok) >= 4:
            counts[f"p:{tok[:4]}"] += 1.0
        padded = f"#{tok}#"
        for i in range(len(padded) - 2):
            counts[f"g:{padded[i:i+3]}"] += 0.35

    norm = math.sqrt(sum(v * v for v in counts.values())) or 1.0
    return {k: round(v / norm, 4) for k, v in counts.most_common(120)}


def cosine_similarity(vec_a: Dict[str, float], vec_b: Dict[str, float]) -> float:
    if not vec_a or not vec_b:
        return 0.0
    if len(vec_a) > len(vec_b):
        vec_a, vec_b = vec_b, vec_a
    dot = sum(val * vec_b.get(key, 0.0) for key, val in vec_a.items())
    return max(0.0, min(1.0, dot))


def jaccard_similarity(text_a: str, text_b: str) -> float:
    set_a = set(tokenize(text_a))
    set_b = set(tokenize(text_b))
    if not set_a or not set_b:
        return 0.0
    return len(set_a & set_b) / len(set_a | set_b)


def infer_memory_category(text: str) -> str:
    lower = (text or "").lower()
    if re.search(r"\b(my name is|i am|i'm|call me|i work as|i live in|my role|user's name|user lives)\b", lower):
        return "identity"
    if re.search(r"\b(prefer|prefers|like|likes|love|dislike|dislikes|hate|favorite|always use|never use|style)\b", lower):
        return "preference"
    if re.search(r"\b(todo|task|deadline|remind|working on|building|goal|project|wants to)\b", lower):
        return "task"
    return "fact"


def parse_inline_memory_command(message: str) -> Tuple[bool, str]:
    """
    Ported from Example/odysseus-dev/src/memory.py `process_inline_memory_command`.
    Matches "remember: X", "memorize: X", "save to memory: X", "note to self: X".
    """
    match = re.match(
        r"^(?:remember|memorize|save to memory|note to self)[:\-]\s+(.+)$",
        (message or "").strip(),
        re.IGNORECASE,
    )
    if not match:
        return False, ""
    return True, match.group(1).strip()


def extract_candidate_facts(messages: List[Dict[str, Any]]) -> List[Dict[str, str]]:
    """
    Ported from Example/odysseus-dev/services/memory/memory_extractor.py `_fallback_memory_candidates`.
    Extracts durable personal, project, and preference facts from user messages.
    """
    candidates: List[Dict[str, str]] = []
    seen = set()

    def _clean(val: str, max_len: int = 110) -> str:
        val = re.sub(r"\s+", " ", val or "").strip(" .,!?:;\"'`")
        if not val or len(val) < 3 or len(val) > max_len:
            return ""
        if re.search(r"https?://|[{}<>]", val):
            return ""
        return val

    def _add(fact_text: str, category: str) -> None:
        cleaned = _clean(fact_text, 140)
        if not cleaned:
            return
        key = cleaned.lower()
        if key in seen:
            return
        seen.add(key)
        candidates.append({"text": cleaned, "category": category})

    for msg in messages[-4:]:
        if str(msg.get("role", "")).lower() != "user":
            continue
        text = str(msg.get("content", "") or "").strip()
        if not text:
            continue

        is_cmd, cmd_text = parse_inline_memory_command(text)
        if is_cmd and cmd_text:
            _add(cmd_text, infer_memory_category(cmd_text))

        m = re.search(r"\bmy name is\s+([A-Za-z][A-Za-z0-9 .'\-]{1,45})\b", text, re.I)
        if m:
            name = _clean(m.group(1), 45)
            if name:
                _add(f"User's name is {name}.", "identity")

        m = re.search(r"\bcall me\s+([A-Za-z][A-Za-z0-9 .'\-]{1,45})\b", text, re.I)
        if m:
            name = _clean(m.group(1), 45)
            if name:
                _add(f"User wants to be called {name}.", "identity")

        m = re.search(r"\bi (?:live in|am from|'m from|work as|am a|work at)\s+([^.!?\n]{2,80})", text, re.I)
        if m:
            info = _clean(m.group(0), 100)
            if info:
                _add(info[0].upper() + info[1:] + ".", "identity")

        m = re.search(r"\bi (prefer|always use|like using|love using|hate|don't like|do not like)\s+([^.!?\n]{3,90})", text, re.I)
        if m:
            verb = m.group(1).lower()
            pref = _clean(m.group(2), 90)
            if pref:
                if verb in ("hate", "don't like", "do not like"):
                    _add(f"User dislikes {pref}.", "preference")
                else:
                    _add(f"User prefers {pref}.", "preference")

        m = re.search(r"\bi(?:'m| am) (?:working on|building|developing)\s+([^.!?\n]{3,100})", text, re.I)
        if m:
            proj = _clean(m.group(1), 100)
            if proj:
                _add(f"User is building {proj}.", "task")

    return candidates[:3]


def split_into_chunks(text: str, chunk_size: int = 900, overlap: int = 180) -> List[str]:
    """
    Ported from Example/odysseus-dev/src/rag_vector.py `_split_into_chunks`.
    Sentence-boundary-aware chunking with sliding overlap.
    """
    cleaned = (text or "").strip()
    if not cleaned:
        return []
    if len(cleaned) <= chunk_size:
        return [cleaned]

    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n{2,}", cleaned) if s.strip()]
    chunks: List[str] = []
    current_chunk: List[str] = []
    current_len = 0

    for sentence in sentences:
        sent_len = len(sentence)
        if sent_len > chunk_size:
            if current_chunk:
                chunks.append(" ".join(current_chunk))
                current_chunk = []
                current_len = 0
            step = max(100, chunk_size - overlap)
            for start in range(0, sent_len, step):
                chunks.append(sentence[start : start + chunk_size])
            continue

        if current_len + sent_len + 1 > chunk_size and current_chunk:
            chunks.append(" ".join(current_chunk))
            overlap_sents: List[str] = []
            overlap_len = 0
            for s in reversed(current_chunk):
                if overlap_len + len(s) > overlap:
                    break
                overlap_sents.insert(0, s)
                overlap_len += len(s) + 1
            current_chunk = overlap_sents
            current_len = sum(len(s) for s in current_chunk) + max(0, len(current_chunk) - 1)

        current_chunk.append(sentence)
        current_len += sent_len + (1 if current_len > 0 else 0)

    if current_chunk:
        chunks.append(" ".join(current_chunk))

    return chunks if chunks else [cleaned]


class HolocronMemoryRAGStore:
    """Thread-safe SQLite store for Cross-Chat Memories and Hybrid RAG Documents."""

    def __init__(self, db_path: Path = DB_PATH) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=10.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        return conn

    def _init_db(self) -> None:
        with _DB_LOCK:
            conn = self._connect()
            try:
                conn.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS memories (
                        id TEXT PRIMARY KEY,
                        text TEXT NOT NULL,
                        category TEXT NOT NULL DEFAULT 'fact',
                        source TEXT NOT NULL DEFAULT 'user',
                        pinned INTEGER NOT NULL DEFAULT 0,
                        uses INTEGER NOT NULL DEFAULT 0,
                        session_id TEXT,
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL,
                        vector_json TEXT NOT NULL DEFAULT '{}'
                    );

                    CREATE TABLE IF NOT EXISTS rag_documents (
                        id TEXT PRIMARY KEY,
                        title TEXT NOT NULL,
                        source TEXT NOT NULL DEFAULT 'upload',
                        doc_type TEXT NOT NULL DEFAULT 'text',
                        chunk_count INTEGER NOT NULL DEFAULT 0,
                        char_count INTEGER NOT NULL DEFAULT 0,
                        created_at TEXT NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS rag_chunks (
                        id TEXT PRIMARY KEY,
                        doc_id TEXT NOT NULL,
                        chunk_index INTEGER NOT NULL,
                        content TEXT NOT NULL,
                        tokens_est INTEGER NOT NULL DEFAULT 0,
                        vector_json TEXT NOT NULL DEFAULT '{}',
                        created_at TEXT NOT NULL,
                        FOREIGN KEY(doc_id) REFERENCES rag_documents(id) ON DELETE CASCADE
                    );

                    CREATE INDEX IF NOT EXISTS idx_rag_chunks_doc_id ON rag_chunks(doc_id);
                    """
                )
                conn.commit()
            finally:
                conn.close()

    # ------------------------------------------------------------------
    # Memory Operations
    # ------------------------------------------------------------------
    def list_memories(self) -> List[Dict[str, Any]]:
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT id, text, category, source, pinned, uses, session_id, created_at FROM memories ORDER BY pinned DESC, created_at DESC"
            ).fetchall()
            return [
                {
                    "id": r["id"],
                    "text": r["text"],
                    "category": r["category"],
                    "source": r["source"],
                    "pinned": bool(r["pinned"]),
                    "uses": int(r["uses"] or 0),
                    "sessionId": r["session_id"],
                    "createdAt": r["created_at"],
                }
                for r in rows
            ]
        finally:
            conn.close()

    def add_memory(
        self,
        text: str,
        category: Optional[str] = None,
        source: str = "user",
        session_id: Optional[str] = None,
        memory_id: Optional[str] = None,
        pinned: Optional[bool] = None,
    ) -> Optional[Dict[str, Any]]:
        cleaned = re.sub(r"\s+", " ", (text or "").strip())
        if not cleaned or len(cleaned) < 2:
            return None

        resolved_category = category if category in ("identity", "preference", "fact", "task") else infer_memory_category(cleaned)
        vec = build_feature_vector(cleaned)

        with _DB_LOCK:
            conn = self._connect()
            try:
                existing_rows = conn.execute("SELECT id, text, category, source, pinned, uses, created_at, vector_json FROM memories").fetchall()
                norm_cleaned = cleaned.rstrip(".!?").strip().lower()
                for row in existing_rows:
                    norm_existing = row["text"].strip().rstrip(".!?").strip().lower()
                    if norm_existing == norm_cleaned:
                        return {
                            "id": row["id"],
                            "text": row["text"],
                            "category": row["category"],
                            "source": row["source"],
                            "pinned": bool(row["pinned"]),
                            "uses": int(row["uses"] or 0),
                            "createdAt": row["created_at"],
                            "duplicate": True,
                        }
                    if source == "auto":
                        if jaccard_similarity(cleaned, row["text"]) >= 0.62:
                            return None

                mid = memory_id or str(uuid.uuid4())
                now = _now_iso()
                is_pinned = 1 if (pinned if pinned is not None else resolved_category == "identity") else 0
                conn.execute(
                    """
                    INSERT OR REPLACE INTO memories (id, text, category, source, pinned, uses, session_id, created_at, updated_at, vector_json)
                    VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
                    """,
                    (mid, cleaned, resolved_category, source, is_pinned, session_id, now, now, json.dumps(vec)),
                )
                conn.commit()
                return {
                    "id": mid,
                    "text": cleaned,
                    "category": resolved_category,
                    "source": source,
                    "pinned": bool(is_pinned),
                    "uses": 0,
                    "sessionId": session_id,
                    "createdAt": now,
                }
            finally:
                conn.close()

    def sync_client_memories(self, client_memories: List[Any]) -> None:
        """Ensure any memories sent from browser IndexedDB are also persisted in SQLite."""
        for item in client_memories or []:
            if isinstance(item, str) and item.strip():
                self.add_memory(item.strip(), source="client")
            elif isinstance(item, dict) and isinstance(item.get("text"), str):
                self.add_memory(
                    item["text"],
                    category=item.get("category"),
                    source=item.get("source", "client"),
                    memory_id=item.get("id"),
                )

    def remove_memory(self, memory_id: str) -> bool:
        with _DB_LOCK:
            conn = self._connect()
            try:
                cur = conn.execute("DELETE FROM memories WHERE id = ?", (memory_id,))
                conn.commit()
                return cur.rowcount > 0
            finally:
                conn.close()

    def clear_memories(self) -> int:
        with _DB_LOCK:
            conn = self._connect()
            try:
                cur = conn.execute("DELETE FROM memories")
                conn.commit()
                return cur.rowcount
            finally:
                conn.close()

    def increment_memory_uses(self, memory_ids: List[str]) -> None:
        if not memory_ids:
            return
        with _DB_LOCK:
            conn = self._connect()
            try:
                placeholders = ",".join("?" for _ in memory_ids)
                conn.execute(
                    f"UPDATE memories SET uses = uses + 1, updated_at = ? WHERE id IN ({placeholders})",
                    [_now_iso(), *memory_ids],
                )
                conn.commit()
            finally:
                conn.close()

    def tidy_memories(self) -> Dict[str, int]:
        """Deduplicate and consolidate stored memories using Jaccard + cosine similarity."""
        with _DB_LOCK:
            conn = self._connect()
            try:
                rows = conn.execute(
                    "SELECT id, text, category, pinned, uses, created_at, vector_json FROM memories ORDER BY pinned DESC, uses DESC, created_at ASC"
                ).fetchall()
                before_count = len(rows)
                kept: List[sqlite3.Row] = []
                to_delete: List[str] = []

                for row in rows:
                    vec_a = json.loads(row["vector_json"] or "{}")
                    is_dup = False
                    for existing in kept:
                        if jaccard_similarity(row["text"], existing["text"]) >= 0.58:
                            is_dup = True
                            break
                        vec_b = json.loads(existing["vector_json"] or "{}")
                        if cosine_similarity(vec_a, vec_b) >= 0.82:
                            is_dup = True
                            break
                    if is_dup:
                        to_delete.append(row["id"])
                    else:
                        kept.append(row)

                if to_delete:
                    placeholders = ",".join("?" for _ in to_delete)
                    conn.execute(f"DELETE FROM memories WHERE id IN ({placeholders})", to_delete)
                    conn.commit()

                return {
                    "before": before_count,
                    "after": len(kept),
                    "removed": len(to_delete),
                }
            finally:
                conn.close()

    def get_relevant_memories(
        self,
        query: str,
        max_items: int = 8,
        threshold: float = 0.04,
    ) -> List[Dict[str, Any]]:
        """
        Ported from Example/odysseus-dev/src/memory.py `get_relevant_memories` +
        `src/memory_vector.py`. Combines vector cosine similarity, Jaccard token overlap,
        and semantic category boosts.
        """
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT id, text, category, source, pinned, uses, created_at, vector_json FROM memories"
            ).fetchall()
        finally:
            conn.close()

        if not rows or not (query or "").strip():
            return []

        q_lower = query.lower().strip()
        q_tokens = set(tokenize(q_lower))
        q_vec = build_feature_vector(q_lower)

        identity_words = {"name", "who", "i", "am", "myself", "me", "my", "background", "profile", "role"}
        preference_words = {"like", "prefer", "favorite", "want", "style", "format", "stack", "use", "code", "write"}
        task_words = {"todo", "task", "project", "working", "build", "app", "feature", "next", "goal"}

        is_identity_q = bool(q_tokens & identity_words)
        is_pref_q = bool(q_tokens & preference_words)
        is_task_q = bool(q_tokens & task_words)

        scored: List[Tuple[float, Dict[str, Any]]] = []
        for r in rows:
            cat = r["category"] or "fact"
            text = r["text"] or ""
            pinned = bool(r["pinned"])
            item_dict = {
                "id": r["id"],
                "text": text,
                "category": cat,
                "source": r["source"],
                "pinned": pinned,
                "uses": int(r["uses"] or 0),
                "createdAt": r["created_at"],
            }

            if cat == "identity" or pinned:
                base = 0.95 if is_identity_q else 0.38
                scored.append((base, item_dict))
                continue

            m_tokens = set(tokenize(text))
            jaccard = len(q_tokens & m_tokens) / len(q_tokens | m_tokens) if (q_tokens and m_tokens) else 0.0
            m_vec = json.loads(r["vector_json"] or "{}") or build_feature_vector(text)
            cos_sim = cosine_similarity(q_vec, m_vec)

            score = 0.65 * cos_sim + 0.35 * jaccard
            if cat == "preference":
                score = max(score, 0.16)
                if is_pref_q:
                    score *= 1.35
            elif cat == "task" and is_task_q:
                score = max(score, 0.12) * 1.35

            if q_lower in text.lower() or text.lower() in q_lower:
                score = max(score, 0.85)

            if score >= threshold:
                scored.append((score, item_dict))

        scored.sort(key=lambda pair: pair[0], reverse=True)
        return [item for _, item in scored[:max_items]]

    # ------------------------------------------------------------------
    # RAG Document & Knowledge Base Operations
    # ------------------------------------------------------------------
    def list_rag_documents(self) -> List[Dict[str, Any]]:
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT id, title, source, doc_type, chunk_count, char_count, created_at FROM rag_documents ORDER BY created_at DESC"
            ).fetchall()
            return [
                {
                    "id": r["id"],
                    "title": r["title"],
                    "source": r["source"],
                    "docType": r["doc_type"],
                    "chunkCount": int(r["chunk_count"] or 0),
                    "charCount": int(r["char_count"] or 0),
                    "createdAt": r["created_at"],
                }
                for r in rows
            ]
        finally:
            conn.close()

    def add_rag_document(
        self,
        title: str,
        content: str,
        source: str = "user-doc",
        doc_type: str = "text",
    ) -> Dict[str, Any]:
        cleaned_title = (title or "Untitled Document").strip()[:160]
        cleaned_content = (content or "").strip()
        if not cleaned_content:
            raise ValueError("Document content cannot be empty.")

        chunks = split_into_chunks(cleaned_content, chunk_size=900, overlap=180)
        doc_id = f"doc_{hashlib.sha256((cleaned_title + ':' + cleaned_content).encode('utf-8')).hexdigest()[:16]}"
        now = _now_iso()

        with _DB_LOCK:
            conn = self._connect()
            try:
                conn.execute("DELETE FROM rag_chunks WHERE doc_id = ?", (doc_id,))
                conn.execute("DELETE FROM rag_documents WHERE id = ?", (doc_id,))

                conn.execute(
                    """
                    INSERT INTO rag_documents (id, title, source, doc_type, chunk_count, char_count, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (doc_id, cleaned_title, source, doc_type, len(chunks), len(cleaned_content), now),
                )

                for idx, chunk_text in enumerate(chunks):
                    chunk_id = f"{doc_id}_c{idx}"
                    vec = build_feature_vector(f"{cleaned_title} {chunk_text}")
                    tok_est = estimate_text_tokens(chunk_text)
                    conn.execute(
                        """
                        INSERT INTO rag_chunks (id, doc_id, chunk_index, content, tokens_est, vector_json, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        """,
                        (chunk_id, doc_id, idx, chunk_text, tok_est, json.dumps(vec), now),
                    )

                conn.commit()
                return {
                    "id": doc_id,
                    "title": cleaned_title,
                    "source": source,
                    "docType": doc_type,
                    "chunkCount": len(chunks),
                    "charCount": len(cleaned_content),
                    "createdAt": now,
                }
            finally:
                conn.close()

    def remove_rag_document(self, doc_id: str) -> bool:
        with _DB_LOCK:
            conn = self._connect()
            try:
                conn.execute("DELETE FROM rag_chunks WHERE doc_id = ?", (doc_id,))
                cur = conn.execute("DELETE FROM rag_documents WHERE id = ?", (doc_id,))
                conn.commit()
                return cur.rowcount > 0
            finally:
                conn.close()

    def clear_rag_documents(self) -> int:
        with _DB_LOCK:
            conn = self._connect()
            try:
                conn.execute("DELETE FROM rag_chunks")
                cur = conn.execute("DELETE FROM rag_documents")
                conn.commit()
                return cur.rowcount
            finally:
                conn.close()

    def search_rag_chunks(
        self,
        query: str,
        k: int = 4,
        threshold: float = 0.10,
    ) -> List[Dict[str, Any]]:
        """
        Ported from Example/odysseus-dev/src/rag_vector.py `search`.
        Hybrid 70% vector similarity + 30% keyword overlap over indexed RAG chunks.
        """
        if not (query or "").strip():
            return []

        conn = self._connect()
        try:
            rows = conn.execute(
                """
                SELECT c.id, c.doc_id, c.chunk_index, c.content, c.tokens_est, c.vector_json,
                       d.title, d.source
                FROM rag_chunks c
                JOIN rag_documents d ON d.id = c.doc_id
                """
            ).fetchall()
        finally:
            conn.close()

        if not rows:
            return []

        q_vec = build_feature_vector(query)
        q_words = set(w for w in tokenize(query) if w not in STOP_WORDS) or set(tokenize(query))
        candidates: List[Dict[str, Any]] = []

        for r in rows:
            c_vec = json.loads(r["vector_json"] or "{}") or build_feature_vector(r["content"])
            vec_sim = cosine_similarity(q_vec, c_vec)

            doc_words = set(tokenize(r["content"] + " " + r["title"]))
            overlap = len(q_words & doc_words)
            kw_score = overlap / len(q_words) if q_words else 0.0

            hybrid_score = (0.70 * vec_sim) + (0.30 * kw_score)
            if hybrid_score >= threshold:
                candidates.append(
                    {
                        "id": r["id"],
                        "docId": r["doc_id"],
                        "title": r["title"],
                        "source": r["source"],
                        "chunkIndex": int(r["chunk_index"]),
                        "content": r["content"],
                        "tokensEst": int(r["tokens_est"] or 0),
                        "similarity": round(hybrid_score, 4),
                    }
                )

        candidates.sort(key=lambda item: item["similarity"], reverse=True)
        return candidates[:k]

    def stats(self) -> Dict[str, Any]:
        conn = self._connect()
        try:
            mem_count = conn.execute("SELECT COUNT(*) FROM memories").fetchone()[0]
            doc_count = conn.execute("SELECT COUNT(*) FROM rag_documents").fetchone()[0]
            chunk_count = conn.execute("SELECT COUNT(*) FROM rag_chunks").fetchone()[0]
            return {
                "memoryCount": int(mem_count),
                "ragDocumentCount": int(doc_count),
                "ragChunkCount": int(chunk_count),
                "dbPath": str(self.db_path),
            }
        finally:
            conn.close()


def compact_messages_for_context(
    messages: List[Dict[str, Any]],
    model_id: str,
    threshold_percent: int = 85,
) -> Tuple[List[Dict[str, Any]], bool, int, int]:
    """
    Ported from Example/odysseus-dev/src/context_compactor.py `trim_for_context`.
    Returns (compacted_messages, was_compacted, estimated_tokens, context_window).
    """
    specs = get_model_specs(model_id)
    context_window = int(specs.get("contextWindow") or 128000)
    clamped_pct = max(50, min(95, int(threshold_percent or 85)))
    budget = max(1024, int(context_window * (clamped_pct / 100.0)) - 1024)

    def _msg_tokens(m: Dict[str, Any]) -> int:
        return estimate_text_tokens(m.get("content", "")) + 6

    total_tokens = sum(_msg_tokens(m) for m in messages)
    if total_tokens <= budget or len(messages) <= 6:
        return messages, False, total_tokens, context_window

    system_msgs = [m for m in messages if m.get("role") == "system"]
    convo_msgs = [m for m in messages if m.get("role") != "system"]

    protected_count = min(8, max(4, len(convo_msgs) // 2))
    recent = list(convo_msgs[-protected_count:])
    older = convo_msgs[:-protected_count]

    while len(recent) > 2 and sum(_msg_tokens(m) for m in (system_msgs + recent)) > budget:
        recent.pop(0)

    summary_lines = []
    for m in older[-14:]:
        role = str(m.get("role", "user")).upper()
        snippet = re.sub(r"\s+", " ", str(m.get("content", "")).strip())[:200]
        if snippet:
            summary_lines.append(f"- {role}: {snippet}{'...' if len(snippet) >= 200 else ''}")

    summary_msg = {
        "role": "system",
        "content": (
            f"[Conversation summary — {len(older)} earlier messages compacted to fit context budget]\n"
            + "\n".join(summary_lines)
        ),
    }

    compacted = system_msgs + [summary_msg] + recent
    new_tokens = sum(_msg_tokens(m) for m in compacted)
    return compacted, True, new_tokens, context_window


# Singleton instance
STORE = HolocronMemoryRAGStore()
