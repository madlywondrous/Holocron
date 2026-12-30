"""
backend/main.py

Entrypoint for Holocron Python Backend.
Supports FastAPI + Uvicorn when installed, and automatically falls back to
the built-in multi-threaded HTTP/SSE server (`backend/server.py`) so `python3 backend/main.py`
always runs cleanly even in environments without third-party packages.
"""

from __future__ import annotations

import asyncio
import hmac
import os
import sys
from pathlib import Path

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
from backend.memory_rag import STORE
from backend.server import prepare_chat_request, run_server

try:
    from backend.async_stream import async_stream_chat_completion
except ImportError:
    async_stream_chat_completion = None

try:
    from fastapi import FastAPI, Request
    from fastapi.middleware.cors import CORSMiddleware
    from fastapi.responses import JSONResponse, StreamingResponse

    _allowed_origins = [
        o.strip()
        for o in os.environ.get(
            "HOLOCRON_ALLOWED_ORIGINS",
            "http://localhost:3000,http://127.0.0.1:3000,tauri://localhost,http://tauri.localhost,https://tauri.localhost",
        ).split(",")
        if o.strip()
    ]
    app = FastAPI(title="Holocron Python Backend", version="1.0.0")
    _expected_token = os.environ.get("HOLOCRON_BACKEND_TOKEN", "").strip()

    @app.middleware("http")
    async def require_backend_token(request: Request, call_next):
        if _expected_token and request.method != "OPTIONS":
            path = request.url.path.rstrip("/") or "/"
            if path not in ("/", "/health", "/v1/health"):
                provided = (request.headers.get("X-Holocron-Token") or "").strip()
                if not hmac.compare_digest(provided, _expected_token):
                    return JSONResponse({"ok": False, "error": "Unauthorized"}, status_code=401)
        return await call_next(request)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=_allowed_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    @app.get("/health")
    @app.get("/v1/health")
    async def health():
        return {
            "ok": True,
            "service": "holocron-python-backend",
            "engine": "fastapi",
            "version": "1.0.0",
            "stats": STORE.stats(),
        }

    @app.post("/v1/models/verify")
    async def verify_models(request: Request):
        body = await request.json()
        return verify_endpoint_and_discover_models(
            provider=str(body.get("provider") or "custom"),
            preset_id=str(body.get("presetId") or body.get("provider") or "custom"),
            api_key=str(body.get("apiKey") or ""),
            base_url=str(body.get("baseUrl") or ""),
            is_local=bool(body.get("isLocal", False)),
        )

    @app.post("/v1/models/probe")
    async def probe_models(request: Request):
        body = await request.json()
        model_ids = body.get("modelIds")
        if not isinstance(model_ids, list) or not model_ids:
            return JSONResponse({"ok": False, "error": "modelIds list is required."}, status_code=400)
        return probe_model_access(
            provider=str(body.get("provider") or "custom"),
            protocol=str(body.get("protocol") or "openai-compat"),
            api_key=str(body.get("apiKey") or ""),
            base_url=str(body.get("baseUrl") or ""),
            model_ids=[str(m) for m in model_ids],
        )

    @app.post("/v1/chat/title")
    async def chat_title(request: Request):
        body = await request.json()
        model = str(body.get("model") or "").strip()
        user_message = str(body.get("userMessage") or "").strip()
        if not model or not user_message:
            return JSONResponse({"ok": False, "error": "model and userMessage are required."}, status_code=400)
        title = await asyncio.to_thread(
            generate_conversation_title,
            provider=str(body.get("provider") or "custom"),
            model=model,
            api_key=str(body.get("apiKey") or ""),
            base_url=str(body.get("baseUrl") or "") or None,
            user_message=user_message,
            assistant_message=str(body.get("assistantMessage") or ""),
        )
        return {"ok": True, "title": title}

    @app.post("/v1/audio/transcribe")
    async def audio_transcribe(request: Request):
        body = await request.json()
        result = await asyncio.to_thread(
            transcribe_audio,
            provider=str(body.get("provider") or ""),
            api_key=str(body.get("apiKey") or ""),
            audio_base64=str(body.get("audioBase64") or ""),
            media_type=str(body.get("mediaType") or "audio/webm"),
            filename=str(body.get("filename") or "recording.webm"),
            base_url=str(body.get("baseUrl") or "") or None,
        )
        status = 200 if result.get("ok") else 400
        return JSONResponse(result, status_code=status)

    @app.post("/v1/chat/stream")
    async def chat_stream(request: Request):
        body = await request.json()
        prepared = prepare_chat_request(body)
        if not prepared["model"]:
            return JSONResponse({"error": "Model ID is required."}, status_code=400)
        if not prepared["messages"]:
            return JSONResponse({"error": "At least one message is required."}, status_code=400)

        if async_stream_chat_completion is not None:
            async def _async_event_stream():
                try:
                    async for chunk in async_stream_chat_completion(
                        **prepared,
                        is_disconnected=request.is_disconnected,
                    ):
                        yield chunk
                    if not await request.is_disconnected():
                        yield "data: [DONE]\n\n"
                except asyncio.CancelledError:
                    return

            return StreamingResponse(
                _async_event_stream(),
                media_type="text/event-stream",
                headers={
                    "Cache-Control": "no-cache, no-transform",
                    "Connection": "keep-alive",
                    "X-Accel-Buffering": "no",
                },
            )

        def _event_stream():
            yield from stream_chat_completion(**prepared)
            yield "data: [DONE]\n\n"

        return StreamingResponse(
            _event_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache, no-transform",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    @app.get("/v1/memory")
    async def get_memories():
        return {"ok": True, "memories": STORE.list_memories(), "stats": STORE.stats()}

    @app.post("/v1/memory")
    async def post_memory(request: Request):
        body = await request.json()
        text = str(body.get("text") or "").strip()
        if not text:
            return JSONResponse({"ok": False, "error": "Memory text is required."}, status_code=400)
        item = STORE.add_memory(
            text=text,
            category=body.get("category"),
            source=str(body.get("source") or "user"),
            session_id=body.get("sessionId"),
            memory_id=body.get("id"),
            pinned=body.get("pinned"),
        )
        return {"ok": True, "memory": item, "memories": STORE.list_memories()}

    @app.post("/v1/memory/tidy")
    async def tidy_memory():
        res = STORE.tidy_memories()
        return {"ok": True, **res, "memories": STORE.list_memories()}

    @app.post("/v1/memory/search")
    async def search_memory(request: Request):
        body = await request.json()
        query = str(body.get("query") or "").strip()
        limit = max(1, min(50, int(body.get("limit") or 8)))
        return {"ok": True, "memories": STORE.get_relevant_memories(query, max_items=limit)}

    @app.delete("/v1/memory")
    async def delete_memory(request: Request):
        try:
            body = await request.json()
        except Exception:
            body = {}
        clear_all = body.get("clearAll") or request.query_params.get("clearAll") == "true"
        if clear_all:
            removed = STORE.clear_memories()
            return {"ok": True, "removed": removed, "memories": []}
        mem_id = str(body.get("id") or request.query_params.get("id") or "").strip()
        if not mem_id:
            return JSONResponse({"ok": False, "error": "Memory id is required."}, status_code=400)
        STORE.remove_memory(mem_id)
        return {"ok": True, "memories": STORE.list_memories()}

    @app.get("/v1/rag/documents")
    async def get_rag_docs():
        return {"ok": True, "documents": STORE.list_rag_documents(), "stats": STORE.stats()}

    @app.post("/v1/rag/documents")
    async def post_rag_doc(request: Request):
        body = await request.json()
        title = str(body.get("title") or "Untitled Document").strip()
        content = str(body.get("content") or "").strip()
        if not content:
            return JSONResponse({"ok": False, "error": "Document content cannot be empty."}, status_code=400)
        doc = STORE.add_rag_document(
            title=title,
            content=content,
            source=str(body.get("source") or "user-doc"),
            doc_type=str(body.get("docType") or "text"),
        )
        return {
            "ok": True,
            "document": doc,
            "documents": STORE.list_rag_documents(),
            "stats": STORE.stats(),
        }

    @app.delete("/v1/rag/documents")
    async def delete_rag_doc(request: Request):
        try:
            body = await request.json()
        except Exception:
            body = {}
        clear_all = body.get("clearAll") or request.query_params.get("clearAll") == "true"
        if clear_all:
            removed = STORE.clear_rag_documents()
            return {"ok": True, "removed": removed, "documents": [], "stats": STORE.stats()}
        doc_id = str(body.get("id") or request.query_params.get("id") or "").strip()
        if not doc_id:
            return JSONResponse({"ok": False, "error": "Document id is required."}, status_code=400)
        STORE.remove_rag_document(doc_id)
        return {"ok": True, "documents": STORE.list_rag_documents(), "stats": STORE.stats()}

    @app.post("/v1/rag/search")
    async def search_rag(request: Request):
        body = await request.json()
        query = str(body.get("query") or "").strip()
        k = int(body.get("k") or 4)
        return {"ok": True, "chunks": STORE.search_rag_chunks(query, k=k)}

    @app.get("/v1/chats")
    async def get_chats():
        return {"ok": True, "sessions": CHAT_STORE.list_sessions(), "stats": CHAT_STORE.stats()}

    @app.put("/v1/chats")
    async def put_chats(request: Request):
        body = await request.json()
        sessions = body.get("sessions")
        if not isinstance(sessions, list):
            return JSONResponse({"ok": False, "error": "sessions list is required."}, status_code=400)
        stats = CHAT_STORE.replace_all_sessions(sessions)
        return {"ok": True, "stats": stats}

    @app.post("/v1/chats/import")
    async def import_chats(request: Request):
        body = await request.json()
        sessions = body.get("sessions")
        if not isinstance(sessions, list):
            return JSONResponse({"ok": False, "error": "sessions list is required."}, status_code=400)
        mode = str(body.get("mode") or "merge").lower()
        if mode == "replace":
            stats = CHAT_STORE.replace_all_sessions(sessions)
        else:
            stats = CHAT_STORE.merge_sessions(sessions)
        return {"ok": True, "stats": stats, "sessions": CHAT_STORE.list_sessions()}

    @app.get("/v1/chats/export")
    async def export_chats():
        return CHAT_STORE.export_all()

    @app.post("/v1/chats/search")
    async def search_chats(request: Request):
        body = await request.json()
        query = str(body.get("query") or "").strip()
        limit = int(body.get("limit") or 30)
        return {"ok": True, "results": CHAT_STORE.search_messages(query, limit=limit)}

except ImportError:
    app = None


if __name__ == "__main__":
    host = os.environ.get("HOLOCRON_BACKEND_HOST", "127.0.0.1")
    port = int(os.environ.get("HOLOCRON_BACKEND_PORT", os.environ.get("BACKEND_PORT", "8000")))
    try:
        import uvicorn

        if app is not None:
            uvicorn.run(app, host=host, port=port, log_level="info")
        else:
            run_server(host=host, port=port)
    except ImportError:
        run_server(host=host, port=port)
