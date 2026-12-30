"""
backend/server.py

Holocron Python Backend HTTP & SSE Streaming Server.
Runs on Python 3.10+ (including Python 3.12) out-of-the-box using standard library
`ThreadingHTTPServer` + `sqlite3` + `urllib/ssl` so it works with zero pip install issues,
while `backend/main.py` also exposes a FastAPI ASGI application if FastAPI/Uvicorn are installed.
"""

from __future__ import annotations

import base64
import hmac
import json
import os
import re
import sys
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List
from urllib.parse import parse_qs, unquote_to_bytes, urlparse

# Ensure project root is on sys.path when invoked as `python3 backend/server.py`
ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.audio_transcribe import transcribe_audio
from backend.chat_db import CHAT_STORE
from backend.llm_engine import (
    generate_conversation_title,
    probe_model_access,
    stream_chat_completion,
    verify_endpoint_and_discover_models,
)
from backend.memory_rag import (
    STORE,
    compact_messages_for_context,
    extract_candidate_facts,
)
from backend.models_catalog import detect_provider_for_model


MAX_ATTACHMENT_TEXT_CHARS = 30_000


def _parse_data_url(url: str) -> tuple[str, bytes]:
    """Parse a data:<mime>[;base64],<payload> URL into (media_type, raw_bytes)."""
    match = re.match(r"^data:([^;,]+)?(;base64)?,(.*)$", url, re.DOTALL)
    if not match:
        return "", b""
    media_type = (match.group(1) or "application/octet-stream").strip().lower()
    is_base64 = bool(match.group(2))
    payload = match.group(3) or ""
    try:
        raw = base64.b64decode(payload) if is_base64 else unquote_to_bytes(payload)
    except Exception:
        return media_type, b""
    return media_type, raw


def _extract_document_text(raw: bytes, media_type: str, filename: str) -> str:
    """Extract readable text from uploaded text/code/PDF files (best-effort without mandatory deps)."""
    if not raw:
        return ""
    lower_name = (filename or "").lower()
    if media_type == "application/pdf" or lower_name.endswith(".pdf"):
        for mod_name in ("pypdf", "PyPDF2"):
            try:
                mod = __import__(mod_name)
                import io
                reader = mod.PdfReader(io.BytesIO(raw))
                pages = [p.extract_text() or "" for p in reader.pages[:40]]
                text = "\n\n".join(p.strip() for p in pages if p.strip())
                if text:
                    return text[:MAX_ATTACHMENT_TEXT_CHARS]
            except Exception:
                continue
        return "[PDF attached — install pypdf in the Python backend to enable automatic PDF text extraction.]"
    try:
        return raw.decode("utf-8", errors="replace")[:MAX_ATTACHMENT_TEXT_CHARS]
    except Exception:
        return ""


def prepare_chat_request(body: Dict[str, Any]) -> Dict[str, Any]:
    """
    Shared pre-processing for `/v1/chat/stream`:
    1. Normalizes incoming messages
    2. Syncs & extracts cross-chat memories
    3. Queries relevant memories & hybrid RAG chunks
    4. Applies context-window compaction if threshold exceeded
    5. Builds the system prompt
    """
    model = str(body.get("model") or "").strip()
    provider = str(body.get("provider") or "").strip() or None
    api_key = str(body.get("apiKey") or "").strip()
    base_url = str(body.get("baseUrl") or "").strip() or None
    session_id = str(body.get("sessionId") or "").strip() or None

    memory_enabled = bool(body.get("memoryEnabled", True))
    rag_enabled = bool(body.get("ragEnabled", True))
    compaction_enabled = bool(body.get("contextCompactionEnabled", True))
    threshold_pct = int(body.get("contextThresholdPercent") or 85)

    custom_system_prompt = str(body.get("systemPrompt") or "").strip()
    raw_temp = body.get("temperature")
    temperature = (
        max(0.0, min(2.0, float(raw_temp)))
        if isinstance(raw_temp, (int, float)) and not isinstance(raw_temp, bool)
        else None
    )
    raw_max_tokens = body.get("maxTokens")
    max_tokens = (
        max(64, min(65536, int(raw_max_tokens)))
        if isinstance(raw_max_tokens, (int, float)) and not isinstance(raw_max_tokens, bool)
        else None
    )
    raw_thinking = body.get("thinkingEnabled")
    thinking_enabled = raw_thinking if isinstance(raw_thinking, bool) else None

    raw_messages = body.get("messages")
    if not isinstance(raw_messages, list):
        raw_messages = []

    normalized_messages: List[Dict[str, Any]] = []
    for m in raw_messages[-200:]:
        if not isinstance(m, dict):
            continue
        role = str(m.get("role") or "user").lower()
        if role not in ("user", "assistant", "system"):
            continue
        images: List[Dict[str, str]] = []
        documents: List[Dict[str, str]] = []
        extra_text_blocks: List[str] = []
        content = m.get("content")
        if not isinstance(content, str):
            parts = m.get("parts")
            text_chunks: List[str] = []
            if isinstance(parts, list):
                for p in parts:
                    if not isinstance(p, dict):
                        continue
                    ptype = p.get("type")
                    if ptype == "text":
                        text_chunks.append(str(p.get("text") or ""))
                    elif ptype == "file" and isinstance(p.get("url"), str):
                        url = p["url"]
                        media_type = str(p.get("mediaType") or "").lower()
                        filename = str(p.get("filename") or "attachment")
                        if url.startswith("data:"):
                            parsed_mime, raw_bytes = _parse_data_url(url)
                            effective_mime = media_type or parsed_mime
                            if effective_mime.startswith("image/") and raw_bytes:
                                images.append({
                                    "mediaType": effective_mime,
                                    "data": base64.b64encode(raw_bytes).decode("ascii"),
                                    "filename": filename,
                                })
                            elif (effective_mime == "application/pdf" or filename.lower().endswith(".pdf")) and raw_bytes:
                                doc_text = _extract_document_text(raw_bytes, "application/pdf", filename)
                                documents.append({
                                    "mediaType": "application/pdf",
                                    "data": base64.b64encode(raw_bytes).decode("ascii"),
                                    "filename": filename,
                                    "textFallback": doc_text if not doc_text.startswith("[PDF attached") else "",
                                })
                            elif raw_bytes:
                                doc_text = _extract_document_text(raw_bytes, effective_mime, filename)
                                if doc_text.strip():
                                    extra_text_blocks.append(f"[Attached file: {filename}]\n{doc_text.strip()}")
            content = "".join(text_chunks)
        if extra_text_blocks:
            content = "\n\n".join([content.strip(), *extra_text_blocks]).strip()
        if content.strip() or images or documents:
            entry: Dict[str, Any] = {"role": role, "content": content.strip()}
            if images:
                entry["images"] = images
            if documents:
                entry["documents"] = documents
            normalized_messages.append(entry)

    client_memories = body.get("memories")
    if isinstance(client_memories, list) and client_memories:
        STORE.sync_client_memories(client_memories)

    # Auto-extract durable facts from recent user messages
    if memory_enabled and normalized_messages:
        for cand in extract_candidate_facts(normalized_messages):
            STORE.add_memory(
                cand["text"],
                category=cand["category"],
                source="auto",
                session_id=session_id,
            )

    last_user_msg = next(
        (m["content"] for m in reversed(normalized_messages) if m["role"] == "user"),
        "",
    )

    matched_memories: List[str] = []
    if memory_enabled and last_user_msg:
        rel_mems = STORE.get_relevant_memories(last_user_msg, max_items=8)
        matched_memories = [m["text"] for m in rel_mems]
        if rel_mems:
            STORE.increment_memory_uses([m["id"] for m in rel_mems])

    # Merge any explicit memories passed by client that weren't in top-8
    if memory_enabled and isinstance(client_memories, list):
        for cm in client_memories:
            txt = cm if isinstance(cm, str) else (cm.get("text") if isinstance(cm, dict) else "")
            if isinstance(txt, str) and txt.strip() and txt.strip() not in matched_memories:
                matched_memories.append(txt.strip())
        matched_memories = matched_memories[:10]

    rag_chunks: List[Dict[str, Any]] = []
    if rag_enabled and last_user_msg:
        rag_chunks = STORE.search_rag_chunks(last_user_msg, k=4)
    if rag_enabled and not rag_chunks and isinstance(body.get("ragChunks"), list):
        for idx, ch in enumerate(body["ragChunks"][:5]):
            if isinstance(ch, dict) and isinstance(ch.get("content"), str) and ch["content"].strip():
                rag_chunks.append({
                    "title": str(ch.get("title") or "Document"),
                    "chunkIndex": int(ch.get("chunkIndex") or idx),
                    "similarity": float(ch.get("similarity") or 0.0),
                    "content": ch["content"].strip(),
                })

    was_compacted = False
    if compaction_enabled and len(normalized_messages) > 6:
        normalized_messages, was_compacted, _, _ = compact_messages_for_context(
            normalized_messages,
            model_id=model,
            threshold_percent=threshold_pct,
        )

    system_prompt = custom_system_prompt or (
        f"You are an AI model ({model}) running inside Holocron, a local-first, multi-provider AI workspace. "
        "Holocron connects users to their own API keys and local models with cross-chat memory, "
        "a local Knowledge Base (RAG), file and image attachments, and per-chat generation controls. "
        "If asked what Holocron is, describe the workspace accurately rather than claiming to be Holocron. "
        "Use concise markdown and short paragraphs when helpful."
    )

    if matched_memories:
        mem_bullet_list = "\n".join(f"- {m}" for m in matched_memories)
        system_prompt += (
            "\n\n### Remembered User Context\n"
            "Use the following facts and preferences remembered from the user's workspace when relevant:\n"
            f"{mem_bullet_list}"
        )

    if rag_chunks:
        rag_sections = []
        for idx, ch in enumerate(rag_chunks, start=1):
            rag_sections.append(
                f"[{idx}] Source: {ch['title']} (chunk #{ch['chunkIndex'] + 1}, relevance {ch['similarity']:.2f}):\n{ch['content']}"
            )
        system_prompt += (
            "\n\n### Retrieved Knowledge Base Context (RAG)\n"
            "Ground your answer in these retrieved excerpts from the user's indexed documents when relevant:\n\n"
            + "\n\n".join(rag_sections)
        )

    resolved_provider = provider or detect_provider_for_model(model, base_url)
    seen_titles: Dict[str, Dict[str, Any]] = {}
    for ch in rag_chunks:
        title = str(ch.get("title") or "Document").strip() or "Document"
        sim = round(float(ch.get("similarity") or 0.0), 3)
        chunk_idx = int(ch.get("chunkIndex") or 0) + 1
        existing = seen_titles.get(title)
        if existing is None or sim > existing["similarity"]:
            seen_titles[title] = {
                "title": title,
                "chunkIndex": chunk_idx,
                "similarity": sim,
            }
    rag_sources = sorted(seen_titles.values(), key=lambda x: x["similarity"], reverse=True)

    return {
        "model": model,
        "provider": resolved_provider,
        "api_key": api_key,
        "base_url": base_url,
        "messages": normalized_messages,
        "system_prompt": system_prompt,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "thinking_enabled": thinking_enabled,
        "memories_used": len(matched_memories),
        "rag_chunks_used": len(rag_chunks),
        "rag_sources": rag_sources,
        "was_compacted": was_compacted,
    }


class HolocronRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:
        # Clean concise log output
        sys.stderr.write(f"[holocron-py] {self.command} {self.path} -> {args[1] if len(args) > 1 else ''}\n")

    def _send_cors_headers(self) -> None:
        allowed_origins = {
            o.strip()
            for o in os.environ.get(
                "HOLOCRON_ALLOWED_ORIGINS",
                "http://localhost:3000,http://127.0.0.1:3000,tauri://localhost,http://tauri.localhost,https://tauri.localhost",
            ).split(",")
            if o.strip()
        }
        origin = (self.headers.get("Origin") or "").strip()
        if origin in allowed_origins:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header(
            "Access-Control-Allow-Headers",
            "Content-Type, Authorization, X-Holocron-Token, X-Google-API-Key, X-OpenAI-API-Key, "
            "X-Anthropic-API-Key, X-OpenRouter-API-Key, X-Groq-API-Key, X-xAI-API-Key, "
            "X-Custom-API-Key, X-Custom-Base-URL",
        )

    def _is_authorized(self) -> bool:
        expected = os.environ.get("HOLOCRON_BACKEND_TOKEN", "").strip()
        if not expected:
            return True
        provided = (self.headers.get("X-Holocron-Token") or "").strip()
        return hmac.compare_digest(provided, expected)

    def _send_json(self, data: Any, status: int = 200) -> None:
        payload = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def _read_json_body(self) -> Dict[str, Any]:
        max_bytes = 5 * 1024 * 1024  # 5 MB hard cap
        raw_len = (self.headers.get("Content-Length") or "0").strip()
        try:
            length = int(raw_len)
        except ValueError:
            return {}
        if length <= 0 or length > max_bytes:
            return {}
        raw = self.rfile.read(length).decode("utf-8", errors="replace")
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"

        try:
            if path in ("/", "/health", "/v1/health"):
                self._send_json(
                    {
                        "ok": True,
                        "service": "holocron-python-backend",
                        "version": "1.0.0",
                        "stats": STORE.stats(),
                    }
                )
                return

            if not self._is_authorized():
                self._send_json({"ok": False, "error": "Unauthorized"}, status=401)
                return

            if path == "/v1/memory":
                self._send_json(
                    {
                        "ok": True,
                        "memories": STORE.list_memories(),
                        "stats": STORE.stats(),
                    }
                )
                return

            if path == "/v1/rag/documents":
                self._send_json(
                    {
                        "ok": True,
                        "documents": STORE.list_rag_documents(),
                        "stats": STORE.stats(),
                    }
                )
                return

            if path == "/v1/chats":
                self._send_json(
                    {
                        "ok": True,
                        "sessions": CHAT_STORE.list_sessions(),
                        "stats": CHAT_STORE.stats(),
                    }
                )
                return

            if path == "/v1/chats/export":
                self._send_json(CHAT_STORE.export_all())
                return

            self._send_json({"ok": False, "error": f"Not found: {path}"}, status=404)
        except Exception as exc:
            self._send_json({"ok": False, "error": "Internal server error."}, status=500)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/")
        if not self._is_authorized():
            self._send_json({"ok": False, "error": "Unauthorized"}, status=401)
            return
        body = self._read_json_body()

        try:
            if path == "/v1/models/verify":
                result = verify_endpoint_and_discover_models(
                    provider=str(body.get("provider") or "custom"),
                    preset_id=str(body.get("presetId") or body.get("provider") or "custom"),
                    api_key=str(body.get("apiKey") or ""),
                    base_url=str(body.get("baseUrl") or ""),
                    is_local=bool(body.get("isLocal", False)),
                )
                self._send_json(result, status=200)
                return

            if path == "/v1/chat/title":
                model = str(body.get("model") or "").strip()
                user_message = str(body.get("userMessage") or "").strip()
                if not model or not user_message:
                    self._send_json({"ok": False, "error": "model and userMessage are required."}, status=400)
                    return
                title = generate_conversation_title(
                    provider=str(body.get("provider") or "custom"),
                    model=model,
                    api_key=str(body.get("apiKey") or ""),
                    base_url=str(body.get("baseUrl") or "") or None,
                    user_message=user_message,
                    assistant_message=str(body.get("assistantMessage") or ""),
                )
                self._send_json({"ok": True, "title": title})
                return

            if path == "/v1/models/probe":
                model_ids = body.get("modelIds")
                if not isinstance(model_ids, list) or not model_ids:
                    self._send_json({"ok": False, "error": "modelIds list is required."}, status=400)
                    return
                result = probe_model_access(
                    provider=str(body.get("provider") or "custom"),
                    protocol=str(body.get("protocol") or "openai-compat"),
                    api_key=str(body.get("apiKey") or ""),
                    base_url=str(body.get("baseUrl") or ""),
                    model_ids=[str(m) for m in model_ids],
                )
                self._send_json(result, status=200)
                return

            if path == "/v1/chat/stream":
                prepared = prepare_chat_request(body)
                if not prepared["model"]:
                    self._send_json({"error": "Model ID is required."}, status=400)
                    return
                if not prepared["messages"]:
                    self._send_json({"error": "At least one message is required."}, status=400)
                    return

                self.send_response(200)
                self._send_cors_headers()
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.send_header("Cache-Control", "no-cache, no-transform")
                self.send_header("Connection", "close")
                self.send_header("X-Accel-Buffering", "no")
                self.end_headers()
                self.close_connection = True

                try:
                    for sse_frame in stream_chat_completion(**prepared):
                        self.wfile.write(sse_frame.encode("utf-8"))
                        self.wfile.flush()
                    self.wfile.write(b"data: [DONE]\n\n")
                    self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError):
                    pass
                return

            if path == "/v1/memory":
                text = str(body.get("text") or "").strip()
                if not text:
                    self._send_json({"ok": False, "error": "Memory text is required."}, status=400)
                    return
                item = STORE.add_memory(
                    text=text,
                    category=body.get("category"),
                    source=str(body.get("source") or "user"),
                    session_id=body.get("sessionId"),
                    memory_id=body.get("id"),
                    pinned=body.get("pinned"),
                )
                self._send_json({"ok": True, "memory": item, "memories": STORE.list_memories()})
                return

            if path == "/v1/memory/tidy":
                result = STORE.tidy_memories()
                self._send_json({"ok": True, **result, "memories": STORE.list_memories()})
                return

            if path == "/v1/memory/search":
                query = str(body.get("query") or "").strip()
                results = STORE.get_relevant_memories(query, max_items=int(body.get("limit") or 8))
                self._send_json({"ok": True, "memories": results})
                return

            if path == "/v1/rag/documents":
                title = str(body.get("title") or "Untitled Document").strip()
                content = str(body.get("content") or "").strip()
                if not content:
                    self._send_json({"ok": False, "error": "Document content cannot be empty."}, status=400)
                    return
                doc = STORE.add_rag_document(
                    title=title,
                    content=content,
                    source=str(body.get("source") or "user-doc"),
                    doc_type=str(body.get("docType") or "text"),
                )
                self._send_json(
                    {
                        "ok": True,
                        "document": doc,
                        "documents": STORE.list_rag_documents(),
                        "stats": STORE.stats(),
                    }
                )
                return

            if path == "/v1/rag/search":
                query = str(body.get("query") or "").strip()
                k = int(body.get("k") or 4)
                chunks = STORE.search_rag_chunks(query, k=k)
                self._send_json({"ok": True, "chunks": chunks})
                return

            if path == "/v1/chats/import":
                sessions = body.get("sessions")
                if not isinstance(sessions, list):
                    self._send_json({"ok": False, "error": "sessions list is required."}, status=400)
                    return
                mode = str(body.get("mode") or "merge").lower()
                stats = (
                    CHAT_STORE.replace_all_sessions(sessions)
                    if mode == "replace"
                    else CHAT_STORE.merge_sessions(sessions)
                )
                self._send_json({"ok": True, "stats": stats, "sessions": CHAT_STORE.list_sessions()})
                return

            if path == "/v1/audio/transcribe":
                result = transcribe_audio(
                    provider=str(body.get("provider") or ""),
                    api_key=str(body.get("apiKey") or ""),
                    audio_base64=str(body.get("audioBase64") or ""),
                    media_type=str(body.get("mediaType") or "audio/webm"),
                    filename=str(body.get("filename") or "recording.webm"),
                    base_url=str(body.get("baseUrl") or "") or None,
                )
                self._send_json(result, status=200 if result.get("ok") else 400)
                return

            if path == "/v1/chats/search":
                query = str(body.get("query") or "").strip()
                limit = int(body.get("limit") or 30)
                self._send_json({"ok": True, "results": CHAT_STORE.search_messages(query, limit=limit)})
                return

            self._send_json({"ok": False, "error": f"Unknown endpoint: {path}"}, status=404)
        except Exception as exc:
            traceback.print_exc()
            self._send_json({"ok": False, "error": "Internal server error."}, status=500)

    def do_PUT(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/")
        if not self._is_authorized():
            self._send_json({"ok": False, "error": "Unauthorized"}, status=401)
            return
        body = self._read_json_body()

        try:
            if path == "/v1/chats":
                sessions = body.get("sessions")
                if not isinstance(sessions, list):
                    self._send_json({"ok": False, "error": "sessions list is required."}, status=400)
                    return
                stats = CHAT_STORE.replace_all_sessions(sessions)
                self._send_json({"ok": True, "stats": stats})
                return

            self._send_json({"ok": False, "error": f"Unknown endpoint: {path}"}, status=404)
        except Exception as exc:
            traceback.print_exc()
            self._send_json({"ok": False, "error": "Internal server error."}, status=500)

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/")
        if not self._is_authorized():
            self._send_json({"ok": False, "error": "Unauthorized"}, status=401)
            return
        query = parse_qs(parsed.query)
        body = self._read_json_body()

        try:
            if path == "/v1/memory":
                if body.get("clearAll") or query.get("clearAll", ["false"])[0] == "true":
                    removed = STORE.clear_memories()
                    self._send_json({"ok": True, "removed": removed, "memories": []})
                    return
                mem_id = str(body.get("id") or (query.get("id") or [""])[0]).strip()
                if not mem_id:
                    self._send_json({"ok": False, "error": "Memory id is required."}, status=400)
                    return
                STORE.remove_memory(mem_id)
                self._send_json({"ok": True, "memories": STORE.list_memories()})
                return

            if path == "/v1/rag/documents":
                if body.get("clearAll") or query.get("clearAll", ["false"])[0] == "true":
                    removed = STORE.clear_rag_documents()
                    self._send_json({"ok": True, "removed": removed, "documents": [], "stats": STORE.stats()})
                    return
                doc_id = str(body.get("id") or (query.get("id") or [""])[0]).strip()
                if not doc_id:
                    self._send_json({"ok": False, "error": "Document id is required."}, status=400)
                    return
                STORE.remove_rag_document(doc_id)
                self._send_json({"ok": True, "documents": STORE.list_rag_documents(), "stats": STORE.stats()})
                return

            self._send_json({"ok": False, "error": f"Unknown endpoint: {path}"}, status=404)
        except Exception as exc:
            self._send_json({"ok": False, "error": "Internal server error."}, status=500)


def run_server(host: str = "127.0.0.1", port: int = 8000) -> None:
    server = ThreadingHTTPServer((host, port), HolocronRequestHandler)
    print(f"Holocron Python Backend listening on http://{host}:{port}")
    sys.stdout.flush()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down Holocron Python Backend...")
        server.server_close()


if __name__ == "__main__":
    host = os.environ.get("HOLOCRON_BACKEND_HOST", "127.0.0.1")
    port = int(os.environ.get("HOLOCRON_BACKEND_PORT", os.environ.get("BACKEND_PORT", "8000")))
    run_server(host=host, port=port)
