"""
backend/async_stream.py

Async SSE streaming for FastAPI backed by `httpx.AsyncClient`.
Enables immediate upstream cancellation when a client clicks Stop (disconnects
or aborts the HTTP request), stopping token generation and freeing sockets
immediately instead of draining sync urllib threads.
"""

from __future__ import annotations

import asyncio
import json
import time
import urllib.parse
from typing import Any, AsyncGenerator, Awaitable, Callable, Dict, List, Optional

import httpx

from backend.llm_engine import (
    _extract_error_message,
    _merge_consecutive_roles,
    _resolve_openai_chat_url,
)


def _sse(payload: Dict[str, Any]) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"
from backend.models_catalog import (
    detect_provider_for_model,
    estimate_cost_usd,
    estimate_text_tokens,
    get_model_specs,
    is_local_url,
)


async def _is_client_gone(is_disconnected: Optional[Callable[[], Awaitable[bool]]]) -> bool:
    if is_disconnected is None:
        return False
    try:
        return bool(await is_disconnected())
    except Exception:
        return False


async def _astream_google_gemini(
    *,
    client: httpx.AsyncClient,
    model_id: str,
    api_key: str,
    messages: List[Dict[str, Any]],
    system_prompt: str,
    temperature: Optional[float] = None,
    max_tokens: Optional[int] = None,
    thinking_enabled: Optional[bool] = None,
    is_disconnected: Optional[Callable[[], Awaitable[bool]]] = None,
) -> AsyncGenerator[Dict[str, Any], None]:
    clean_id = model_id.removeprefix("models/")
    merged_msgs = _merge_consecutive_roles([m for m in messages if m.get("role") != "system"])
    extra_sys = [m["content"] for m in messages if m.get("role") == "system" and m.get("content")]
    full_system = "\n\n".join([system_prompt, *extra_sys]).strip()

    contents: List[Dict[str, Any]] = []
    for m in merged_msgs:
        gemini_role = "model" if m["role"] == "assistant" else "user"
        parts: List[Dict[str, Any]] = []
        for img in m.get("images") or []:
            if isinstance(img, dict) and img.get("data") and img.get("mediaType"):
                parts.append({"inlineData": {"mimeType": img["mediaType"], "data": img["data"]}})
        for doc in m.get("documents") or []:
            if isinstance(doc, dict) and doc.get("data") and doc.get("mediaType"):
                parts.append({"inlineData": {"mimeType": doc["mediaType"], "data": doc["data"]}})
        if m.get("content"):
            parts.append({"text": m["content"]})
        if parts:
            contents.append({"role": gemini_role, "parts": parts})

    if not contents:
        contents = [{"role": "user", "parts": [{"text": "Hello"}]}]

    payload: Dict[str, Any] = {"contents": contents}
    if full_system:
        payload["systemInstruction"] = {"parts": [{"text": full_system}]}
    gen_config: Dict[str, Any] = {}
    if temperature is not None:
        gen_config["temperature"] = temperature
    if max_tokens is not None:
        gen_config["maxOutputTokens"] = max_tokens
    if thinking_enabled is False:
        gen_config["thinkingConfig"] = {"thinkingBudget": 0}
    if gen_config:
        payload["generationConfig"] = gen_config

    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{urllib.parse.quote(clean_id)}:streamGenerateContent?alt=sse"
    )
    headers = {
        "Content-Type": "application/json",
        "Accept": "text/event-stream",
        "Connection": "close",
        "x-goog-api-key": api_key,
        "User-Agent": "Holocron-Backend/1.0",
    }

    emitted_any_text = False
    last_finish_reason = ""

    try:
        async with client.stream("POST", url, json=payload, headers=headers, timeout=httpx.Timeout(35.0, connect=10.0)) as resp:
            if resp.status_code >= 400:
                raw_err = (await resp.aread()).decode("utf-8", errors="replace")
                yield {"type": "error", "error": f"Gemini API Error: {_extract_error_message(raw_err, resp.status_code)}"}
                return

            async for line in resp.aiter_lines():
                if await _is_client_gone(is_disconnected):
                    return
                stripped = line.strip()
                if not stripped or not stripped.startswith("data:"):
                    continue
                data_str = stripped[5:].strip()
                if not data_str or data_str == "[DONE]":
                    continue
                try:
                    chunk = json.loads(data_str)
                except Exception:
                    continue

                for cand in chunk.get("candidates") or []:
                    fr = cand.get("finishReason")
                    if isinstance(fr, str) and fr:
                        last_finish_reason = fr
                    content_obj = cand.get("content") or {}
                    for part in content_obj.get("parts") or []:
                        text = part.get("text")
                        if isinstance(text, str) and text:
                            emitted_any_text = True
                            if part.get("thought") is True:
                                yield {"type": "reasoning-delta", "text": text}
                            else:
                                yield {"type": "text-delta", "text": text}

                usage_meta = chunk.get("usageMetadata")
                if isinstance(usage_meta, dict):
                    in_tok = usage_meta.get("promptTokenCount")
                    out_tok = usage_meta.get("candidatesTokenCount")
                    thought_tok = usage_meta.get("thoughtsTokenCount")
                    yield {
                        "type": "raw-usage",
                        "inputTokens": int(in_tok) if isinstance(in_tok, int) else 0,
                        "outputTokens": int(out_tok) if isinstance(out_tok, int) else 0,
                        "reasoningTokens": int(thought_tok) if isinstance(thought_tok, int) else 0,
                    }

        if not emitted_any_text and last_finish_reason:
            yield {
                "type": "text-delta",
                "text": f"*(Gemini returned no text — finish reason: `{last_finish_reason}`. Try regenerating or switching models.)*",
            }
    except asyncio.CancelledError:
        return
    except httpx.TimeoutException:
        yield {
            "type": "error",
            "error": f"Gemini timed out on '{clean_id}' after 35s. Google's '-latest' alias or thinking models can stall under load — try picking a specific Flash/Lite model in the picker and retry.",
        }
    except Exception as e:
        yield {"type": "error", "error": f"Gemini connection error: {str(e)[:200]}"}


async def _astream_anthropic(
    *,
    client: httpx.AsyncClient,
    model_id: str,
    api_key: str,
    messages: List[Dict[str, Any]],
    system_prompt: str,
    temperature: Optional[float] = None,
    max_tokens: Optional[int] = None,
    is_disconnected: Optional[Callable[[], Awaitable[bool]]] = None,
) -> AsyncGenerator[Dict[str, Any], None]:
    merged_msgs = _merge_consecutive_roles([m for m in messages if m.get("role") != "system"])
    extra_sys = [m["content"] for m in messages if m.get("role") == "system" and m.get("content")]
    full_system = "\n\n".join([system_prompt, *extra_sys]).strip()

    if merged_msgs and merged_msgs[0]["role"] != "user":
        merged_msgs.insert(0, {"role": "user", "content": "Continue."})

    anthropic_msgs: List[Dict[str, Any]] = []
    for m in merged_msgs:
        imgs = m.get("images") or []
        docs = m.get("documents") or []
        if imgs or docs:
            blocks: List[Dict[str, Any]] = [
                {
                    "type": "image",
                    "source": {"type": "base64", "media_type": img["mediaType"], "data": img["data"]},
                }
                for img in imgs
                if isinstance(img, dict) and img.get("data") and img.get("mediaType")
            ]
            for doc in docs:
                if isinstance(doc, dict) and doc.get("data") and doc.get("mediaType"):
                    blocks.append({
                        "type": "document",
                        "source": {"type": "base64", "media_type": doc["mediaType"], "data": doc["data"]},
                    })
            if m.get("content"):
                blocks.append({"type": "text", "text": m["content"]})
            anthropic_msgs.append({"role": m["role"], "content": blocks})
        else:
            anthropic_msgs.append({"role": m["role"], "content": m.get("content") or ""})

    payload: Dict[str, Any] = {
        "model": model_id,
        "max_tokens": max_tokens if max_tokens is not None else 8192,
        "messages": anthropic_msgs,
        "stream": True,
    }
    if temperature is not None:
        payload["temperature"] = temperature
    if full_system:
        payload["system"] = full_system

    headers = {
        "Content-Type": "application/json",
        "Accept": "text/event-stream",
        "x-api-key": api_key,
        "anthropic-version": "2023-06-01",
        "User-Agent": "Holocron-Backend/1.0",
    }

    in_tokens = 0
    out_tokens = 0

    try:
        async with client.stream(
            "POST",
            "https://api.anthropic.com/v1/messages",
            json=payload,
            headers=headers,
            timeout=httpx.Timeout(90.0, connect=10.0),
        ) as resp:
            if resp.status_code >= 400:
                raw_err = (await resp.aread()).decode("utf-8", errors="replace")
                yield {"type": "error", "error": f"Anthropic API Error: {_extract_error_message(raw_err, resp.status_code)}"}
                return

            async for line in resp.aiter_lines():
                if await _is_client_gone(is_disconnected):
                    return
                stripped = line.strip()
                if not stripped or not stripped.startswith("data:"):
                    continue
                data_str = stripped[5:].strip()
                if not data_str or data_str == "[DONE]":
                    continue
                try:
                    event = json.loads(data_str)
                except Exception:
                    continue

                etype = event.get("type")
                if etype == "message_start":
                    u = (event.get("message") or {}).get("usage") or {}
                    if isinstance(u.get("input_tokens"), int):
                        in_tokens = u["input_tokens"]
                elif etype == "content_block_delta":
                    delta = event.get("delta") or {}
                    if delta.get("type") == "text_delta" and delta.get("text"):
                        yield {"type": "text-delta", "text": delta["text"]}
                    elif delta.get("type") == "thinking_delta" and delta.get("thinking"):
                        yield {"type": "reasoning-delta", "text": delta["thinking"]}
                elif etype == "message_delta":
                    u = event.get("usage") or {}
                    if isinstance(u.get("output_tokens"), int):
                        out_tokens = u["output_tokens"]
                elif etype == "error":
                    err_msg = (event.get("error") or {}).get("message") or "Anthropic stream error"
                    yield {"type": "error", "error": err_msg}
                    return

        if in_tokens or out_tokens:
            yield {"type": "raw-usage", "inputTokens": in_tokens, "outputTokens": out_tokens, "reasoningTokens": 0}
    except asyncio.CancelledError:
        return
    except Exception as e:
        yield {"type": "error", "error": f"Anthropic connection error: {str(e)[:200]}"}


async def _astream_openai_compatible(
    *,
    client: httpx.AsyncClient,
    provider: str,
    model_id: str,
    api_key: str,
    base_url: Optional[str],
    messages: List[Dict[str, Any]],
    system_prompt: str,
    temperature: Optional[float] = None,
    max_tokens: Optional[int] = None,
    is_disconnected: Optional[Callable[[], Awaitable[bool]]] = None,
) -> AsyncGenerator[Dict[str, Any], None]:
    target_url = _resolve_openai_chat_url(provider, base_url)
    formatted_messages: List[Dict[str, Any]] = [{"role": "system", "content": system_prompt}]
    for m in messages:
        imgs = m.get("images") or []
        docs = m.get("documents") or []
        text_content = m.get("content") or ""
        if docs:
            doc_notes = []
            for doc in docs:
                if not isinstance(doc, dict):
                    continue
                fname = doc.get("filename") or "document.pdf"
                fallback = (doc.get("textFallback") or "").strip()
                if fallback:
                    doc_notes.append(f"[Attached PDF: {fname}]\n{fallback}")
                else:
                    doc_notes.append(
                        f"[Attached PDF: {fname} — native PDF vision isn't supported on this endpoint; install pypdf in the Python backend for text extraction.]"
                    )
            if doc_notes:
                text_content = "\n\n".join([text_content.strip(), *doc_notes]).strip()
        if imgs:
            blocks: List[Dict[str, Any]] = []
            if text_content:
                blocks.append({"type": "text", "text": text_content})
            for img in imgs:
                if isinstance(img, dict) and img.get("data") and img.get("mediaType"):
                    blocks.append({
                        "type": "image_url",
                        "image_url": {"url": f"data:{img['mediaType']};base64,{img['data']}"},
                    })
            formatted_messages.append({"role": m["role"], "content": blocks})
        else:
            formatted_messages.append({"role": m["role"], "content": text_content})

    headers: Dict[str, str] = {
        "Content-Type": "application/json",
        "Accept": "text/event-stream",
        "User-Agent": "Holocron-Backend/1.0",
    }
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    if provider == "openrouter" or "openrouter.ai" in target_url:
        headers["HTTP-Referer"] = "http://localhost:3000"
        headers["X-Title"] = "Holocron Chat"

    def _build_body(include_stream_options: bool) -> Dict[str, Any]:
        body: Dict[str, Any] = {
            "model": model_id,
            "messages": formatted_messages,
            "stream": True,
        }
        if temperature is not None:
            body["temperature"] = temperature
        if max_tokens is not None:
            body["max_tokens"] = max_tokens
        if include_stream_options and not is_local_url(target_url):
            body["stream_options"] = {"include_usage": True}
        return body

    try:
        for include_opts in (True, False):
            async with client.stream(
                "POST",
                target_url,
                json=_build_body(include_opts),
                headers=headers,
                timeout=httpx.Timeout(90.0, connect=10.0),
            ) as resp:
                if resp.status_code == 400 and include_opts:
                    await resp.aread()
                    continue
                if resp.status_code >= 400:
                    raw_err = (await resp.aread()).decode("utf-8", errors="replace")
                    label = provider.upper() if provider else "API"
                    yield {"type": "error", "error": f"{label} Error: {_extract_error_message(raw_err, resp.status_code)}"}
                    return

                async for line in resp.aiter_lines():
                    if await _is_client_gone(is_disconnected):
                        return
                    stripped = line.strip()
                    if not stripped or not stripped.startswith("data:"):
                        continue
                    data_str = stripped[5:].strip()
                    if not data_str or data_str == "[DONE]":
                        continue
                    try:
                        chunk = json.loads(data_str)
                    except Exception:
                        continue

                    if isinstance(chunk.get("error"), dict):
                        yield {"type": "error", "error": chunk["error"].get("message") or "Provider stream error"}
                        return

                    for choice in chunk.get("choices") or []:
                        delta = choice.get("delta") or {}
                        reasoning = delta.get("reasoning_content") or delta.get("reasoning")
                        if isinstance(reasoning, str) and reasoning:
                            yield {"type": "reasoning-delta", "text": reasoning}
                        content = delta.get("content")
                        if isinstance(content, str) and content:
                            yield {"type": "text-delta", "text": content}

                    usage = chunk.get("usage")
                    if isinstance(usage, dict):
                        in_tok = usage.get("prompt_tokens")
                        out_tok = usage.get("completion_tokens")
                        details = usage.get("completion_tokens_details") or {}
                        r_tok = details.get("reasoning_tokens")
                        yield {
                            "type": "raw-usage",
                            "inputTokens": int(in_tok) if isinstance(in_tok, int) else 0,
                            "outputTokens": int(out_tok) if isinstance(out_tok, int) else 0,
                            "reasoningTokens": int(r_tok) if isinstance(r_tok, int) else 0,
                        }
                return
    except asyncio.CancelledError:
        return
    except Exception as e:
        yield {"type": "error", "error": f"Connection error: {str(e)[:200]}"}


async def async_stream_chat_completion(
    *,
    provider: str,
    model: str,
    api_key: str,
    messages: List[Dict[str, Any]],
    system_prompt: str,
    base_url: Optional[str] = None,
    memories_used: int = 0,
    rag_chunks_used: int = 0,
    rag_sources: Optional[List[Dict[str, Any]]] = None,
    was_compacted: bool = False,
    temperature: Optional[float] = None,
    max_tokens: Optional[int] = None,
    thinking_enabled: Optional[bool] = None,
    is_disconnected: Optional[Callable[[], Awaitable[bool]]] = None,
) -> AsyncGenerator[str, None]:
    clean_model = model.strip().removeprefix("custom:").removeprefix("models/")
    resolved_provider = provider or detect_provider_for_model(clean_model, base_url)
    start_ts = time.perf_counter()
    first_token_ts: Optional[float] = None
    output_text_parts: List[str] = []
    reasoning_text_parts: List[str] = []
    raw_in_tokens = 0
    raw_out_tokens = 0
    raw_reasoning_tokens = 0
    errored = False

    async with httpx.AsyncClient() as client:
        if resolved_provider == "google":
            gen = _astream_google_gemini(
                client=client,
                model_id=clean_model,
                api_key=api_key,
                messages=messages,
                system_prompt=system_prompt,
                temperature=temperature,
                max_tokens=max_tokens,
                thinking_enabled=thinking_enabled,
                is_disconnected=is_disconnected,
            )
        elif resolved_provider == "anthropic":
            gen = _astream_anthropic(
                client=client,
                model_id=clean_model,
                api_key=api_key,
                messages=messages,
                system_prompt=system_prompt,
                temperature=temperature,
                max_tokens=max_tokens,
                is_disconnected=is_disconnected,
            )
        else:
            gen = _astream_openai_compatible(
                client=client,
                provider=resolved_provider,
                model_id=clean_model,
                api_key=api_key,
                base_url=base_url,
                messages=messages,
                system_prompt=system_prompt,
                temperature=temperature,
                max_tokens=max_tokens,
                is_disconnected=is_disconnected,
            )

        try:
            async for event in gen:
                if await _is_client_gone(is_disconnected):
                    await gen.aclose()
                    return
                etype = event.get("type")
                if etype == "text-delta":
                    if first_token_ts is None:
                        first_token_ts = time.perf_counter()
                    output_text_parts.append(event["text"])
                    yield _sse(event)
                elif etype == "reasoning-delta":
                    if first_token_ts is None:
                        first_token_ts = time.perf_counter()
                    reasoning_text_parts.append(event["text"])
                    yield _sse(event)
                elif etype == "raw-usage":
                    raw_in_tokens = max(raw_in_tokens, int(event.get("inputTokens") or 0))
                    raw_out_tokens = max(raw_out_tokens, int(event.get("outputTokens") or 0))
                    raw_reasoning_tokens = max(raw_reasoning_tokens, int(event.get("reasoningTokens") or 0))
                elif etype == "error":
                    errored = True
                    yield _sse(event)
        except asyncio.CancelledError:
            await gen.aclose()
            return

    if errored or await _is_client_gone(is_disconnected):
        return

    end_ts = time.perf_counter()
    response_time_ms = max(1, int((end_ts - start_ts) * 1000))
    ttft_ms = int((first_token_ts - start_ts) * 1000) if first_token_ts is not None else None

    full_input_text = system_prompt + "\n" + "\n".join(m.get("content", "") for m in messages)
    full_output_text = "".join(output_text_parts)
    full_reasoning_text = "".join(reasoning_text_parts)

    is_estimated = raw_in_tokens == 0 and raw_out_tokens == 0
    input_tokens = raw_in_tokens if raw_in_tokens > 0 else estimate_text_tokens(full_input_text)
    output_tokens = raw_out_tokens if raw_out_tokens > 0 else estimate_text_tokens(full_output_text)
    reasoning_tokens = (
        raw_reasoning_tokens
        if raw_reasoning_tokens > 0
        else (estimate_text_tokens(full_reasoning_text) if full_reasoning_text else 0)
    )
    total_tokens = input_tokens + output_tokens

    gen_seconds = (end_ts - first_token_ts) if (first_token_ts and end_ts > first_token_ts) else (response_time_ms / 1000.0)
    tokens_per_second = round(output_tokens / max(gen_seconds, 0.05), 2) if output_tokens > 0 else 0.0

    specs = get_model_specs(clean_model)
    context_window = specs["contextWindow"]
    context_percent = round(min(100.0, (total_tokens / max(1, context_window)) * 100.0), 2)
    cost_usd = estimate_cost_usd(
        clean_model,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        provider=resolved_provider,
        base_url=base_url,
    )

    usage_payload: Dict[str, Any] = {
        "inputTokens": input_tokens,
        "outputTokens": output_tokens,
        "totalTokens": total_tokens,
        "responseTimeMs": response_time_ms,
        "tokensPerSecond": tokens_per_second,
        "contextWindow": context_window,
        "contextPercent": context_percent,
        "costUsd": cost_usd,
        "isEstimated": is_estimated,
    }
    if reasoning_tokens > 0:
        usage_payload["reasoningTokens"] = reasoning_tokens
    if ttft_ms is not None:
        usage_payload["ttftMs"] = ttft_ms
    if memories_used > 0:
        usage_payload["memoriesUsed"] = memories_used
    if rag_chunks_used > 0:
        usage_payload["ragChunksUsed"] = rag_chunks_used
    if rag_sources:
        usage_payload["ragSources"] = rag_sources
    if was_compacted:
        usage_payload["wasCompacted"] = True

    yield _sse({"type": "usage", "usage": usage_payload})
