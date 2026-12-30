"""
backend/chat_db.py

Persistent SQLite-backed chat history store (sessions, tabs, messages + FTS5
full-text search) for Holocron. Uses the same SQLite database file as
memory_rag.py (`backend/data/holocron.db`) with WAL mode enabled.
"""

from __future__ import annotations

import json
import re
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import os

DATA_DIR = Path(os.environ.get("HOLOCRON_DATA_DIR") or (Path(__file__).resolve().parent / "data"))
DB_PATH = DATA_DIR / "holocron.db"

_CHAT_DB_LOCK = threading.Lock()


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _extract_message_text(msg: Dict[str, Any]) -> str:
    parts = msg.get("parts")
    if isinstance(parts, list):
        chunks = [
            str(p.get("text") or "")
            for p in parts
            if isinstance(p, dict) and p.get("type") == "text"
        ]
        joined = "".join(chunks)
        if joined:
            return joined
    content = msg.get("content")
    return str(content) if content is not None else ""


def _sanitize_fts_query(raw: str) -> str:
    tokens = re.findall(r"[a-zA-Z0-9_]+", (raw or "").strip())
    if not tokens:
        return ""
    return " ".join(f'"{t}"*' for t in tokens[:12])


class HolocronChatStore:
    """Thread-safe SQLite store for Sessions, Tabs, Messages, and FTS5 search."""

    def __init__(self, db_path: Path = DB_PATH) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._has_fts5 = False
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=10.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def _init_db(self) -> None:
        with _CHAT_DB_LOCK:
            conn = self._connect()
            try:
                conn.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS chat_sessions (
                        id TEXT PRIMARY KEY,
                        name TEXT NOT NULL,
                        active_tab_id TEXT,
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL,
                        sort_order INTEGER NOT NULL DEFAULT 0
                    );

                    CREATE TABLE IF NOT EXISTS chat_tabs (
                        id TEXT PRIMARY KEY,
                        session_id TEXT NOT NULL,
                        name TEXT NOT NULL,
                        model TEXT NOT NULL,
                        settings_json TEXT,
                        sort_order INTEGER NOT NULL DEFAULT 0,
                        updated_at TEXT NOT NULL,
                        FOREIGN KEY(session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
                    );

                    CREATE TABLE IF NOT EXISTS chat_messages (
                        id TEXT PRIMARY KEY,
                        tab_id TEXT NOT NULL,
                        session_id TEXT NOT NULL,
                        role TEXT NOT NULL,
                        content TEXT NOT NULL,
                        parts_json TEXT,
                        metadata_json TEXT,
                        model TEXT,
                        created_at TEXT NOT NULL,
                        usage_json TEXT,
                        sort_order INTEGER NOT NULL DEFAULT 0,
                        FOREIGN KEY(tab_id) REFERENCES chat_tabs(id) ON DELETE CASCADE
                    );

                    CREATE INDEX IF NOT EXISTS idx_chat_tabs_session_id ON chat_tabs(session_id);
                    CREATE INDEX IF NOT EXISTS idx_chat_messages_tab_id ON chat_messages(tab_id);
                    CREATE INDEX IF NOT EXISTS idx_chat_messages_session_id ON chat_messages(session_id);
                    """
                )
                try:
                    conn.execute(
                        """
                        CREATE VIRTUAL TABLE IF NOT EXISTS chat_messages_fts USING fts5(
                            message_id UNINDEXED,
                            session_id UNINDEXED,
                            tab_id UNINDEXED,
                            content
                        );
                        """
                    )
                    self._has_fts5 = True
                except sqlite3.OperationalError:
                    self._has_fts5 = False
                # Forward-compatible migration for older DBs missing parts_json / metadata_json
                existing_cols = {
                    row["name"]
                    for row in conn.execute("PRAGMA table_info(chat_messages)").fetchall()
                }
                if "parts_json" not in existing_cols:
                    conn.execute("ALTER TABLE chat_messages ADD COLUMN parts_json TEXT")
                if "metadata_json" not in existing_cols:
                    conn.execute("ALTER TABLE chat_messages ADD COLUMN metadata_json TEXT")
                conn.commit()
            finally:
                conn.close()

    def _upsert_session_tx(
        self,
        conn: sqlite3.Connection,
        session: Dict[str, Any],
        sort_order: int = 0,
    ) -> None:
        session_id = str(session.get("id") or "").strip() or str(uuid.uuid4())
        name = str(session.get("name") or "New Session").strip() or "New Session"
        created_at = str(session.get("createdAt") or _now_iso())
        updated_at = str(session.get("updatedAt") or _now_iso())
        tabs = session.get("tabs") if isinstance(session.get("tabs"), list) else []
        active_tab_id = str(session.get("activeTabId") or "")

        conn.execute(
            """
            INSERT INTO chat_sessions (id, name, active_tab_id, created_at, updated_at, sort_order)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                active_tab_id = excluded.active_tab_id,
                created_at = excluded.created_at,
                updated_at = excluded.updated_at,
                sort_order = excluded.sort_order
            """,
            (session_id, name, active_tab_id, created_at, updated_at, sort_order),
        )

        # Clean existing tabs/messages/fts entries for this session before rewriting
        if self._has_fts5:
            conn.execute("DELETE FROM chat_messages_fts WHERE session_id = ?", (session_id,))
        conn.execute("DELETE FROM chat_tabs WHERE session_id = ?", (session_id,))

        for tab_idx, tab in enumerate(tabs):
            if not isinstance(tab, dict):
                continue
            tab_id = str(tab.get("id") or "").strip() or str(uuid.uuid4())
            tab_name = str(tab.get("name") or "New Tab").strip() or "New Tab"
            tab_model = str(tab.get("model") or "").strip()
            settings = tab.get("settings")
            settings_json = json.dumps(settings) if isinstance(settings, dict) and settings else None
            messages = tab.get("messages") if isinstance(tab.get("messages"), list) else []

            conn.execute(
                """
                INSERT INTO chat_tabs (id, session_id, name, model, settings_json, sort_order, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (tab_id, session_id, tab_name, tab_model, settings_json, tab_idx, updated_at),
            )

            for msg_idx, msg in enumerate(messages):
                if not isinstance(msg, dict):
                    continue
                msg_id = str(msg.get("id") or "").strip() or str(uuid.uuid4())
                role = str(msg.get("role") or "user")
                content = _extract_message_text(msg)
                parts = msg.get("parts")
                parts_json = (
                    json.dumps(parts)
                    if isinstance(parts, list)
                    else json.dumps([{"type": "text", "text": content}])
                )
                metadata = msg.get("metadata") if isinstance(msg.get("metadata"), dict) else {}
                model_val = metadata.get("model", msg.get("model"))
                model = str(model_val) if model_val is not None else None
                msg_created_at = str(metadata.get("createdAt") or msg.get("createdAt") or updated_at)
                usage = metadata.get("usage", msg.get("usage"))
                usage_json = json.dumps(usage) if isinstance(usage, dict) else None
                merged_meta = dict(metadata)
                if "createdAt" not in merged_meta:
                    merged_meta["createdAt"] = msg_created_at
                if model is not None and "model" not in merged_meta:
                    merged_meta["model"] = model
                if isinstance(usage, dict) and "usage" not in merged_meta:
                    merged_meta["usage"] = usage
                metadata_json = json.dumps(merged_meta)

                conn.execute(
                    """
                    INSERT OR REPLACE INTO chat_messages
                        (id, tab_id, session_id, role, content, parts_json, metadata_json, model, created_at, usage_json, sort_order)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        msg_id,
                        tab_id,
                        session_id,
                        role,
                        content,
                        parts_json,
                        metadata_json,
                        model,
                        msg_created_at,
                        usage_json,
                        msg_idx,
                    ),
                )
                if self._has_fts5 and content:
                    conn.execute(
                        """
                        INSERT INTO chat_messages_fts (message_id, session_id, tab_id, content)
                        VALUES (?, ?, ?, ?)
                        """,
                        (msg_id, session_id, tab_id, content),
                    )

    def replace_all_sessions(self, sessions: List[Dict[str, Any]]) -> Dict[str, int]:
        """Atomically replace all stored sessions (used for full sync & JSON import)."""
        with _CHAT_DB_LOCK:
            conn = self._connect()
            try:
                if self._has_fts5:
                    conn.execute("DELETE FROM chat_messages_fts")
                conn.execute("DELETE FROM chat_messages")
                conn.execute("DELETE FROM chat_tabs")
                conn.execute("DELETE FROM chat_sessions")

                for idx, session in enumerate(sessions):
                    if isinstance(session, dict):
                        self._upsert_session_tx(conn, session, sort_order=idx)

                # Forward-compatible migration for older DBs missing parts_json / metadata_json
                existing_cols = {
                    row["name"]
                    for row in conn.execute("PRAGMA table_info(chat_messages)").fetchall()
                }
                if "parts_json" not in existing_cols:
                    conn.execute("ALTER TABLE chat_messages ADD COLUMN parts_json TEXT")
                if "metadata_json" not in existing_cols:
                    conn.execute("ALTER TABLE chat_messages ADD COLUMN metadata_json TEXT")
                conn.commit()
                return self._stats_conn(conn)
            finally:
                conn.close()

    def merge_sessions(self, sessions: List[Dict[str, Any]]) -> Dict[str, int]:
        """Upsert incoming sessions without deleting existing ones (safe JSON import merge)."""
        with _CHAT_DB_LOCK:
            conn = self._connect()
            try:
                row = conn.execute("SELECT COALESCE(MAX(sort_order), -1) AS m FROM chat_sessions").fetchone()
                next_order = int(row["m"]) + 1 if row else 0
                for offset, session in enumerate(sessions):
                    if isinstance(session, dict):
                        self._upsert_session_tx(conn, session, sort_order=next_order + offset)
                # Forward-compatible migration for older DBs missing parts_json / metadata_json
                existing_cols = {
                    row["name"]
                    for row in conn.execute("PRAGMA table_info(chat_messages)").fetchall()
                }
                if "parts_json" not in existing_cols:
                    conn.execute("ALTER TABLE chat_messages ADD COLUMN parts_json TEXT")
                if "metadata_json" not in existing_cols:
                    conn.execute("ALTER TABLE chat_messages ADD COLUMN metadata_json TEXT")
                conn.commit()
                return self._stats_conn(conn)
            finally:
                conn.close()

    def upsert_session(self, session: Dict[str, Any]) -> None:
        with _CHAT_DB_LOCK:
            conn = self._connect()
            try:
                session_id = str(session.get("id") or "")
                existing = conn.execute(
                    "SELECT sort_order FROM chat_sessions WHERE id = ?",
                    (session_id,),
                ).fetchone()
                if existing is not None:
                    order = int(existing["sort_order"])
                else:
                    row = conn.execute("SELECT COALESCE(MAX(sort_order), -1) AS m FROM chat_sessions").fetchone()
                    order = int(row["m"]) + 1 if row else 0
                self._upsert_session_tx(conn, session, sort_order=order)
                # Forward-compatible migration for older DBs missing parts_json / metadata_json
                existing_cols = {
                    row["name"]
                    for row in conn.execute("PRAGMA table_info(chat_messages)").fetchall()
                }
                if "parts_json" not in existing_cols:
                    conn.execute("ALTER TABLE chat_messages ADD COLUMN parts_json TEXT")
                if "metadata_json" not in existing_cols:
                    conn.execute("ALTER TABLE chat_messages ADD COLUMN metadata_json TEXT")
                conn.commit()
            finally:
                conn.close()

    def delete_session(self, session_id: str) -> bool:
        with _CHAT_DB_LOCK:
            conn = self._connect()
            try:
                if self._has_fts5:
                    conn.execute("DELETE FROM chat_messages_fts WHERE session_id = ?", (session_id,))
                cur = conn.execute("DELETE FROM chat_sessions WHERE id = ?", (session_id,))
                # Forward-compatible migration for older DBs missing parts_json / metadata_json
                existing_cols = {
                    row["name"]
                    for row in conn.execute("PRAGMA table_info(chat_messages)").fetchall()
                }
                if "parts_json" not in existing_cols:
                    conn.execute("ALTER TABLE chat_messages ADD COLUMN parts_json TEXT")
                if "metadata_json" not in existing_cols:
                    conn.execute("ALTER TABLE chat_messages ADD COLUMN metadata_json TEXT")
                conn.commit()
                return cur.rowcount > 0
            finally:
                conn.close()

    def list_sessions(self) -> List[Dict[str, Any]]:
        with _CHAT_DB_LOCK:
            conn = self._connect()
            try:
                session_rows = conn.execute(
                    "SELECT id, name, active_tab_id, created_at, updated_at FROM chat_sessions ORDER BY sort_order ASC, created_at ASC"
                ).fetchall()
                tab_rows = conn.execute(
                    "SELECT id, session_id, name, model, settings_json FROM chat_tabs ORDER BY sort_order ASC"
                ).fetchall()
                msg_rows = conn.execute(
                    "SELECT id, tab_id, role, content, parts_json, metadata_json, model, created_at, usage_json FROM chat_messages ORDER BY sort_order ASC"
                ).fetchall()

                messages_by_tab: Dict[str, List[Dict[str, Any]]] = {}
                for row in msg_rows:
                    parts: List[Dict[str, Any]] = [{"type": "text", "text": row["content"]}]
                    if row["parts_json"]:
                        try:
                            parsed_parts = json.loads(row["parts_json"])
                            if isinstance(parsed_parts, list):
                                parts = parsed_parts
                        except json.JSONDecodeError:
                            pass

                    metadata: Dict[str, Any] = {"createdAt": row["created_at"]}
                    if row["metadata_json"]:
                        try:
                            parsed_meta = json.loads(row["metadata_json"])
                            if isinstance(parsed_meta, dict):
                                metadata = parsed_meta
                        except json.JSONDecodeError:
                            pass
                    if row["model"] is not None and "model" not in metadata:
                        metadata["model"] = row["model"]
                    if row["usage_json"] and "usage" not in metadata:
                        try:
                            metadata["usage"] = json.loads(row["usage_json"])
                        except json.JSONDecodeError:
                            pass

                    msg: Dict[str, Any] = {
                        "id": row["id"],
                        "role": row["role"],
                        "parts": parts,
                        "metadata": metadata,
                    }
                    messages_by_tab.setdefault(row["tab_id"], []).append(msg)

                tabs_by_session: Dict[str, List[Dict[str, Any]]] = {}
                for row in tab_rows:
                    tab: Dict[str, Any] = {
                        "id": row["id"],
                        "name": row["name"],
                        "model": row["model"],
                        "messages": messages_by_tab.get(row["id"], []),
                    }
                    if row["settings_json"]:
                        try:
                            parsed = json.loads(row["settings_json"])
                            if isinstance(parsed, dict) and parsed:
                                tab["settings"] = parsed
                        except json.JSONDecodeError:
                            pass
                    tabs_by_session.setdefault(row["session_id"], []).append(tab)

                result: List[Dict[str, Any]] = []
                for row in session_rows:
                    tabs = tabs_by_session.get(row["id"], [])
                    active_tab_id = row["active_tab_id"] or (tabs[0]["id"] if tabs else "")
                    result.append(
                        {
                            "id": row["id"],
                            "name": row["name"],
                            "tabs": tabs,
                            "activeTabId": active_tab_id,
                            "createdAt": row["created_at"],
                            "updatedAt": row["updated_at"],
                        }
                    )
                return result
            finally:
                conn.close()

    def search_messages(self, query: str, limit: int = 30) -> List[Dict[str, Any]]:
        cleaned = (query or "").strip()
        if not cleaned:
            return []
        capped_limit = max(1, min(100, int(limit or 30)))

        with _CHAT_DB_LOCK:
            conn = self._connect()
            try:
                rows: List[sqlite3.Row] = []
                if self._has_fts5:
                    fts_q = _sanitize_fts_query(cleaned)
                    if fts_q:
                        rows = conn.execute(
                            """
                            SELECT
                                m.id AS message_id,
                                m.session_id,
                                s.name AS session_name,
                                m.tab_id,
                                t.name AS tab_name,
                                m.role,
                                m.content,
                                m.created_at
                            FROM chat_messages_fts f
                            JOIN chat_messages m ON m.id = f.message_id
                            JOIN chat_tabs t ON t.id = m.tab_id
                            JOIN chat_sessions s ON s.id = m.session_id
                            WHERE chat_messages_fts MATCH ?
                            ORDER BY bm25(chat_messages_fts)
                            LIMIT ?
                            """,
                            (fts_q, capped_limit),
                        ).fetchall()
                else:
                    like_q = f"%{cleaned}%"
                    rows = conn.execute(
                        """
                        SELECT
                            m.id AS message_id,
                            m.session_id,
                            s.name AS session_name,
                            m.tab_id,
                            t.name AS tab_name,
                            m.role,
                            m.content,
                            m.created_at
                        FROM chat_messages m
                        JOIN chat_tabs t ON t.id = m.tab_id
                        JOIN chat_sessions s ON s.id = m.session_id
                        WHERE m.content LIKE ?
                        ORDER BY m.created_at DESC
                        LIMIT ?
                        """,
                        (like_q, capped_limit),
                    ).fetchall()

                return [
                    {
                        "messageId": r["message_id"],
                        "sessionId": r["session_id"],
                        "sessionName": r["session_name"],
                        "tabId": r["tab_id"],
                        "tabName": r["tab_name"],
                        "role": r["role"],
                        "content": r["content"],
                        "createdAt": r["created_at"],
                    }
                    for r in rows
                ]
            finally:
                conn.close()

    def export_all(self) -> Dict[str, Any]:
        return {
            "version": 1,
            "app": "Holocron",
            "exportedAt": _now_iso(),
            "sessions": self.list_sessions(),
        }

    def _stats_conn(self, conn: sqlite3.Connection) -> Dict[str, int]:
        sessions = int(conn.execute("SELECT COUNT(*) FROM chat_sessions").fetchone()[0])
        tabs = int(conn.execute("SELECT COUNT(*) FROM chat_tabs").fetchone()[0])
        messages = int(conn.execute("SELECT COUNT(*) FROM chat_messages").fetchone()[0])
        return {"sessions": sessions, "tabs": tabs, "messages": messages}

    def stats(self) -> Dict[str, int]:
        with _CHAT_DB_LOCK:
            conn = self._connect()
            try:
                return self._stats_conn(conn)
            finally:
                conn.close()


CHAT_STORE = HolocronChatStore()
