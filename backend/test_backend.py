"""
backend/test_backend.py

Stdlib unittest suite for Holocron's Python backend (runs with zero extra deps):
    python3 -m unittest backend/test_backend.py -v
"""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from backend.memory_rag import (
    HolocronMemoryRAGStore,
    compact_messages_for_context,
    extract_candidate_facts,
    parse_inline_memory_command,
    split_into_chunks,
)
from backend.models_catalog import (
    detect_provider_for_model,
    estimate_cost_usd,
    is_chat_model,
    normalize_base_url,
)


class TestModelsCatalog(unittest.TestCase):
    def test_detect_provider(self) -> None:
        self.assertEqual(detect_provider_for_model("gemini-2.5-pro"), "google")
        self.assertEqual(detect_provider_for_model("gpt-4o-mini"), "openai")
        self.assertEqual(detect_provider_for_model("claude-3-7-sonnet-latest"), "anthropic")
        self.assertEqual(detect_provider_for_model("grok-3"), "xai")
        self.assertEqual(detect_provider_for_model("openai/gpt-4o-mini"), "openrouter")
        self.assertEqual(detect_provider_for_model("llama3", "http://localhost:11434/v1"), "custom")

    def test_is_chat_model_filters_non_chat(self) -> None:
        self.assertTrue(is_chat_model("gpt-4o"))
        self.assertTrue(is_chat_model("gemini-2.5-flash-lite"))
        self.assertFalse(is_chat_model("text-embedding-3-small"))
        self.assertFalse(is_chat_model("whisper-1"))
        self.assertFalse(is_chat_model("dall-e-3"))
        self.assertFalse(is_chat_model("gemini-2.5-flash-exp"))
        self.assertFalse(is_chat_model("gemini-2.5-pro-001"))
        self.assertFalse(is_chat_model("gpt-4o-2025-04-14"))
        self.assertFalse(is_chat_model("gemini-2.5-flash-preview-tts"))
        self.assertFalse(is_chat_model("gemini-2.5-flash-native-audio"))

    def test_normalize_base_url(self) -> None:
        self.assertEqual(normalize_base_url("localhost:11434/v1/models"), "http://localhost:11434/v1")
        self.assertEqual(normalize_base_url("https://api.openai.com/v1/chat/completions"), "https://api.openai.com/v1")
        self.assertEqual(normalize_base_url("https://example.com/"), "https://example.com")

    def test_estimate_cost_local_is_zero(self) -> None:
        self.assertEqual(estimate_cost_usd("gpt-4o", 1000, 1000, base_url="http://127.0.0.1:11434/v1"), 0.0)
        cost = estimate_cost_usd("gpt-4o-mini", 1_000_000, 1_000_000, provider="openai")
        self.assertIsNotNone(cost)
        assert cost is not None
        self.assertAlmostEqual(cost, 0.75, places=4)


class TestMemoryAndRAG(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.store = HolocronMemoryRAGStore(Path(self._tmp.name) / "test.db")

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_inline_command_parsing(self) -> None:
        ok, text = parse_inline_memory_command("remember: I prefer concise TypeScript examples")
        self.assertTrue(ok)
        self.assertEqual(text, "I prefer concise TypeScript examples")
        ok2, _ = parse_inline_memory_command("hello there")
        self.assertFalse(ok2)

    def test_fact_extraction(self) -> None:
        facts = extract_candidate_facts([{"role": "user", "content": "My name is Alex. I prefer dark mode."}])
        texts = " ".join(f["text"] for f in facts).lower()
        self.assertIn("alex", texts)
        self.assertIn("dark mode", texts)

    def test_memory_crud_and_search(self) -> None:
        item = self.store.add_memory("User prefers Python FastAPI backends.", category="preference")
        self.assertIsNotNone(item)
        assert item is not None

        hits = self.store.get_relevant_memories("fastapi backend")
        self.assertEqual(len(hits), 1)
        self.assertEqual(hits[0]["id"], item["id"])

        dup = self.store.add_memory("User prefers Python FastAPI backends.", category="preference")
        assert dup is not None
        self.assertTrue(dup.get("duplicate"))

        dup_punct = self.store.add_memory("User prefers Python FastAPI backends!", category="preference")
        assert dup_punct is not None
        self.assertTrue(dup_punct.get("duplicate"))

        self.assertTrue(self.store.remove_memory(item["id"]))
        self.assertEqual(len(self.store.list_memories()), 0)

    def test_rag_doc_ids_hash_full_content(self) -> None:
        prefix = "Shared intro paragraph. " * 25
        d1 = self.store.add_rag_document("Doc", prefix + "Conclusion ALPHA.")
        d2 = self.store.add_rag_document("Doc", prefix + "Conclusion BETA.")
        self.assertNotEqual(d1["id"], d2["id"])
        self.assertEqual(len(self.store.list_rag_documents()), 2)

    def test_rag_chunking_and_search(self) -> None:
        chunks = split_into_chunks("Sentence one. " * 120, chunk_size=300, overlap=60)
        self.assertGreater(len(chunks), 2)

        self.store.add_rag_document(
            "Architecture",
            "Holocron uses a Python backend with SQLite WAL storage for cross-chat memory and RAG.",
        )
        hits = self.store.search_rag_chunks("SQLite WAL storage", k=2)
        self.assertGreaterEqual(len(hits), 1)
        self.assertEqual(hits[0]["title"], "Architecture")

    def test_context_compaction(self) -> None:
        long_msg = "x" * 6000
        msgs = [{"role": "user" if i % 2 == 0 else "assistant", "content": f"Turn {i}: {long_msg}"} for i in range(20)]
        compacted, was_compacted, new_tokens, _ = compact_messages_for_context(
            msgs, model_id="llama3-8b", threshold_percent=70
        )
        self.assertTrue(was_compacted)
        self.assertEqual(compacted[0]["role"], "system")
        self.assertIn("compacted", compacted[0]["content"].lower())
        self.assertGreater(new_tokens, 0)

    def test_prepare_chat_request_settings(self) -> None:
        from backend.server import prepare_chat_request

        prepared = prepare_chat_request({
            "model": "gemini-2.5-flash-lite",
            "messages": [{"role": "user", "content": "Hello"}],
            "systemPrompt": "Reply in haiku only.",
            "temperature": 0.4,
            "maxTokens": 1024,
            "thinkingEnabled": False,
        })
        self.assertTrue(prepared["system_prompt"].startswith("Reply in haiku only."))
        self.assertAlmostEqual(prepared["temperature"], 0.4)
        self.assertEqual(prepared["max_tokens"], 1024)
        self.assertFalse(prepared["thinking_enabled"])

    def test_prepare_chat_request_attachments_and_vision(self) -> None:
        import base64
        from backend.llm_engine import _merge_consecutive_roles
        from backend.server import prepare_chat_request

        png_b64 = base64.b64encode(b"\x89PNG\r\n\x1a\n").decode("ascii")
        txt_b64 = base64.b64encode(b"print('hello world')").decode("ascii")
        prepared = prepare_chat_request({
            "model": "gpt-4o-mini",
            "messages": [
                {
                    "role": "user",
                    "parts": [
                        {"type": "text", "text": "Inspect these"},
                        {
                            "type": "file",
                            "mediaType": "image/png",
                            "filename": "shot.png",
                            "url": f"data:image/png;base64,{png_b64}",
                        },
                        {
                            "type": "file",
                            "mediaType": "text/x-python",
                            "filename": "demo.py",
                            "url": f"data:text/x-python;base64,{txt_b64}",
                        },
                    ],
                }
            ],
        })
        self.assertEqual(len(prepared["messages"]), 1)
        msg = prepared["messages"][0]
        self.assertIn("Inspect these", msg["content"])
        self.assertIn("[Attached file: demo.py]", msg["content"])
        self.assertIn("print('hello world')", msg["content"])
        self.assertEqual(len(msg.get("images", [])), 1)
        self.assertEqual(msg["images"][0]["mediaType"], "image/png")

        merged = _merge_consecutive_roles([
            {"role": "user", "content": "First", "images": msg["images"]},
            {"role": "user", "content": "Second"},
        ])
        self.assertEqual(len(merged), 1)
        self.assertEqual(len(merged[0].get("images", [])), 1)

    def test_sanitize_title(self) -> None:
        from backend.llm_engine import _sanitize_title

        self.assertEqual(_sanitize_title('"Python Async Streaming Setup."'), "Python Async Streaming Setup")
        self.assertEqual(_sanitize_title("Title: **SQLite FTS5 Search**!"), "SQLite FTS5 Search")
        self.assertLessEqual(len(_sanitize_title("A very long title that keeps going on and on forever")), 44)


class TestChatHistoryDB(unittest.TestCase):
    def setUp(self) -> None:
        from backend.chat_db import HolocronChatStore

        self._tmp = tempfile.TemporaryDirectory()
        self.chat_store = HolocronChatStore(Path(self._tmp.name) / "chat_test.db")

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_replace_list_search_export_and_merge(self) -> None:
        sample = [
            {
                "id": "s1",
                "name": "Project Notes",
                "activeTabId": "t1",
                "createdAt": "2026-12-01T10:00:00Z",
                "updatedAt": "2026-12-01T10:05:00Z",
                "tabs": [
                    {
                        "id": "t1",
                        "name": "Backend Plan",
                        "model": "gemini-2.5-flash",
                        "settings": {"temperature": 0.3, "maxTokens": 1024},
                        "messages": [
                            {
                                "id": "m1",
                                "role": "user",
                                "parts": [{"type": "text", "text": "How should we persist chat history with SQLite FTS5?"}],
                                "metadata": {"createdAt": "2026-12-01T10:00:00Z"},
                            },
                            {
                                "id": "m2",
                                "role": "assistant",
                                "parts": [{"type": "text", "text": "Use WAL mode with foreign keys enabled."}],
                                "metadata": {
                                    "model": "gemini-2.5-flash",
                                    "usage": {"inputTokens": 12, "outputTokens": 8, "totalTokens": 20},
                                    "createdAt": "2026-12-01T10:01:00Z",
                                },
                            },
                        ],
                    }
                ],
            }
        ]

        stats = self.chat_store.replace_all_sessions(sample)
        self.assertEqual(stats, {"sessions": 1, "tabs": 1, "messages": 2})

        loaded = self.chat_store.list_sessions()
        self.assertEqual(len(loaded), 1)
        self.assertEqual(loaded[0]["tabs"][0]["settings"]["temperature"], 0.3)
        self.assertEqual(loaded[0]["tabs"][0]["messages"][1]["metadata"]["usage"]["totalTokens"], 20)
        self.assertEqual(loaded[0]["tabs"][0]["messages"][0]["parts"][0]["text"], "How should we persist chat history with SQLite FTS5?")

        hits = self.chat_store.search_messages("FTS5")
        self.assertEqual(len(hits), 1)
        self.assertEqual(hits[0]["messageId"], "m1")

        exported = self.chat_store.export_all()
        self.assertEqual(exported["version"], 1)
        self.assertEqual(exported["app"], "Holocron")
        self.assertEqual(len(exported["sessions"]), 1)

        merge_stats = self.chat_store.merge_sessions([
            {
                "id": "s2",
                "name": "Second Session",
                "activeTabId": "t2",
                "createdAt": "2026-12-02T10:00:00Z",
                "updatedAt": "2026-12-02T10:00:00Z",
                "tabs": [{"id": "t2", "name": "Scratch", "model": "gpt-4o-mini", "messages": []}],
            }
        ])
        self.assertEqual(merge_stats, {"sessions": 2, "tabs": 2, "messages": 2})

        self.assertTrue(self.chat_store.delete_session("s1"))
        self.assertEqual(len(self.chat_store.search_messages("FTS5")), 0)
        self.assertEqual(self.chat_store.stats(), {"sessions": 1, "tabs": 1, "messages": 0})


if __name__ == "__main__":
    unittest.main()
