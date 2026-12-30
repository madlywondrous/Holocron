"""
backend/llm_engine.py

Universal Python LLM Streaming & Endpoint Discovery Engine for Holocron.
Ported from Example/odysseus-dev (src/llm_core.py, src/endpoint_resolver.py, routes/model_routes.py).

Supports:
1. Google Gemini Native API (/v1beta/models/{model}:streamGenerateContent?alt=sse)
   with live ModelService.ListModels verification & automatic fallback when a deprecated
   model ID (e.g. gemini-2.5-flash) is rejected by Google AI Studio.
2. Anthropic Native Messages API (/v1/messages)
3. OpenAI & OpenAI-Compatible Cloud APIs (OpenAI, OpenRouter, Groq, DeepSeek, xAI Grok,
   Mistral, Together, Fireworks, NVIDIA NIM, Perplexity, Featherless, Z.AI, Custom URLs)
4. Local LLM Servers (Ollama native /api/chat & /api/tags, Ollama /v1, LM Studio, vLLM, llama.cpp)
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
import ipaddress
import json
import re
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, Generator, List, Optional

try:
    import certifi
    SSL_CONTEXT = ssl.create_default_context(cafile=certifi.where())
except Exception:
    SSL_CONTEXT = ssl.create_default_context()

from backend.models_catalog import (
    detect_provider_for_model,
    estimate_cost_usd,
    estimate_text_tokens,
    get_model_specs,
    is_chat_model,
    is_local_url,
    normalize_base_url,
)


def _merge_consecutive_roles(messages: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Ensure strict user/assistant alternation for providers like Google Gemini and Anthropic
    that reject consecutive messages with the same role. Preserves attached images & PDFs.
    """
    merged: List[Dict[str, Any]] = []
    for msg in messages:
        role = msg.get("role", "user")
        content = (msg.get("content") or "").strip()
        images = msg.get("images") if isinstance(msg.get("images"), list) else []
        documents = msg.get("documents") if isinstance(msg.get("documents"), list) else []
        if not content and not images and not documents:
            continue
        if merged and merged[-1]["role"] == role:
            if content:
                merged[-1]["content"] = (merged[-1]["content"] + "\n\n" + content).strip()
            if images:
                merged[-1].setdefault("images", []).extend(images)
            if documents:
                merged[-1].setdefault("documents", []).extend(documents)
        else:
            entry: Dict[str, Any] = {"role": role, "content": content}
            if images:
                entry["images"] = list(images)
            if documents:
                entry["documents"] = list(documents)
            merged.append(entry)
    return merged


def _extract_error_message(raw_body: str, status_code: int) -> str:
    detail = f"HTTP {status_code}"
    if not raw_body:
        return detail
    try:
        parsed = json.loads(raw_body)
        if isinstance(parsed, dict):
            err = parsed.get("error")
            if isinstance(err, dict):
                return str(err.get("message") or err.get("status") or detail)[:280]
            if isinstance(err, str):
                return err[:280]
            if isinstance(parsed.get("message"), str):
                return parsed["message"][:280]
            if isinstance(parsed.get("detail"), str):
                return parsed["detail"][:280]
        elif isinstance(parsed, list) and parsed and isinstance(parsed[0], dict):
            err = parsed[0].get("error")
            if isinstance(err, dict) and err.get("message"):
                return str(err["message"])[:280]
    except Exception:
        pass
    return raw_body.strip()[:280] or detail


def _gemini_priority_score(model_id: str) -> tuple:
    """Sort active Gemini models returned by ModelService.ListModels."""
    m = model_id.lower()
    if m.startswith("gemini-3") and "flash" in m and "lite" not in m:
        return (0, m)
    if m.startswith("gemini-3") and "pro" in m:
        return (1, m)
    if m.startswith("gemini-3"):
        return (2, m)
    if m.startswith("gemini-2.5-flash-lite"):
        return (3, m)
    if m == "gemini-2.5-pro":
        return (4, m)
    if m == "gemini-flash-latest":
        return (5, m)
    if m == "gemini-pro-latest":
        return (6, m)
    if m == "gemini-2.5-flash":
        return (7, m)
    return (8, m)


def validate_outbound_base_url(raw_url: str) -> Optional[str]:
    """
    Validate user-supplied LLM endpoint base URLs against basic SSRF & scheme risks.
    Returns an error message string if rejected, or None if safe.
    """
    url = (raw_url or "").strip()
    if not url:
        return None
    parsed = urllib.parse.urlparse(url)
    scheme = (parsed.scheme or "").lower()
    if scheme not in ("http", "https"):
        return "Base URL must use http:// or https://."
    host = (parsed.hostname or "").strip().lower()
    if not host:
        return "Base URL must include a valid hostname."

    # Block well-known cloud metadata hostnames
    if host in ("metadata.google.internal", "metadata.goog", "instance-data"):
        return "Access to metadata endpoints is blocked."

    is_loopback_or_local = host in ("localhost", "127.0.0.1", "::1") or host.endswith(".local")
    is_private_ip = False
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_link_local or ip.is_multicast or ip.is_unspecified:
            return "Access to link-local, multicast, or unspecified IP addresses is blocked."
        is_loopback_or_local = is_loopback_or_local or ip.is_loopback
        is_private_ip = ip.is_private
    except ValueError:
        pass

    # Require HTTPS for public internet hosts so API keys are never sent in plaintext
    if scheme == "http" and not (is_loopback_or_local or is_private_ip):
        return "Public endpoints must use https:// to protect API keys in transit."
    return None


def verify_endpoint_and_discover_models(
    provider: str,
    preset_id: str,
    api_key: str,
    base_url: str,
    is_local: bool = False,
) -> Dict[str, Any]:
    """
    Probes a cloud or local LLM endpoint, measures latency, and discovers available chat models.
    """
    t0 = time.time()
    clean_key = (api_key or "").strip()
    norm_base = normalize_base_url(base_url)

    url_error = validate_outbound_base_url(norm_base)
    if url_error:
        return {"ok": False, "error": url_error, "latencyMs": 0, "models": []}

    if not is_local and not clean_key:
        return {"ok": False, "error": "API key is required for cloud providers.", "latencyMs": 0, "models": []}

    protocol = "openai-compat"
    if provider == "google" or preset_id == "google" or "generativelanguage.googleapis.com" in norm_base:
        protocol = "google"
    elif provider == "anthropic" or preset_id == "anthropic" or "anthropic.com" in norm_base:
        protocol = "anthropic"

    headers: Dict[str, str] = {
        "Accept": "application/json",
        "User-Agent": "Holocron-Backend/1.0",
    }

    if protocol == "google":
        target_url = "https://generativelanguage.googleapis.com/v1beta/models"
        headers["x-goog-api-key"] = clean_key
    elif protocol == "anthropic":
        target_url = "https://api.anthropic.com/v1/models"
        headers["x-api-key"] = clean_key
        headers["anthropic-version"] = "2023-06-01"
    else:
        if not norm_base:
            return {"ok": False, "error": "Base URL is required.", "latencyMs": 0, "models": []}
        # OpenRouter: /v1/models is public, so verify the key against /v1/auth/key first
        if preset_id == "openrouter" or "openrouter.ai" in norm_base:
            auth_req = urllib.request.Request(
                "https://openrouter.ai/api/v1/auth/key",
                headers={"Accept": "application/json", "Authorization": f"Bearer {clean_key}", "User-Agent": "Holocron-Backend/1.0"},
                method="GET",
            )
            try:
                with urllib.request.urlopen(auth_req, timeout=10, context=SSL_CONTEXT):
                    pass
            except urllib.error.HTTPError as e:
                latency_ms = int((time.time() - t0) * 1000)
                return {"ok": False, "error": f"Invalid OpenRouter API key (HTTP {e.code}).", "latencyMs": latency_ms, "models": []}
            except Exception as e:
                latency_ms = int((time.time() - t0) * 1000)
                return {"ok": False, "error": f"OpenRouter auth check failed: {str(e)[:140]}", "latencyMs": latency_ms, "models": []}

        # Perplexity: does not expose GET /models; verify via minimal chat completion
        if preset_id == "perplexity" or "perplexity.ai" in norm_base:
            pplx_body = json.dumps({
                "model": "sonar",
                "messages": [{"role": "user", "content": "hi"}],
                "max_tokens": 1,
            }).encode("utf-8")
            pplx_req = urllib.request.Request(
                "https://api.perplexity.ai/chat/completions",
                data=pplx_body,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {clean_key}",
                    "User-Agent": "Holocron-Backend/1.0",
                },
                method="POST",
            )
            try:
                with urllib.request.urlopen(pplx_req, timeout=10, context=SSL_CONTEXT):
                    pass
            except urllib.error.HTTPError as e:
                latency_ms = int((time.time() - t0) * 1000)
                if e.code in (401, 403):
                    return {"ok": False, "error": "Invalid Perplexity API key.", "latencyMs": latency_ms, "models": []}
            except Exception as e:
                latency_ms = int((time.time() - t0) * 1000)
                return {"ok": False, "error": f"Perplexity check failed: {str(e)[:140]}", "latencyMs": latency_ms, "models": []}
            latency_ms = int((time.time() - t0) * 1000)
            return {
                "ok": True,
                "latencyMs": latency_ms,
                "presetId": "perplexity",
                "provider": "custom",
                "providerName": "Perplexity Sonar",
                "baseUrl": norm_base or "https://api.perplexity.ai",
                "protocol": "openai-compat",
                "models": [
                    {"id": "sonar-pro", "label": "Sonar Pro", "provider": "custom", "providerLabel": "Perplexity", "contextWindow": 200000, "inputPrice": 3, "outputPrice": 15},
                    {"id": "sonar", "label": "Sonar", "provider": "custom", "providerLabel": "Perplexity", "contextWindow": 128000, "inputPrice": 1, "outputPrice": 1},
                    {"id": "sonar-reasoning-pro", "label": "Sonar Reasoning Pro", "provider": "custom", "providerLabel": "Perplexity", "contextWindow": 128000, "inputPrice": 2, "outputPrice": 8},
                ],
            }

        if norm_base.endswith(("/v1", "/v4", "/api")):
            target_url = f"{norm_base}/models"
        else:
            target_url = f"{norm_base}/v1/models"
        if clean_key:
            headers["Authorization"] = f"Bearer {clean_key}"

    req = urllib.request.Request(target_url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=12, context=SSL_CONTEXT) as resp:
            raw_data = resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        latency_ms = int((time.time() - t0) * 1000)
        body_text = ""
        try:
            body_text = e.read().decode("utf-8", errors="replace")
        except Exception:
            pass
        if is_local and e.code == 404 and "11434" in norm_base:
            return _probe_ollama_native_tags(norm_base, t0)
        err_msg = _extract_error_message(body_text, e.code)
        return {"ok": False, "error": f"Offline / Auth Error — {err_msg}", "latencyMs": latency_ms, "models": []}
    except Exception as e:
        latency_ms = int((time.time() - t0) * 1000)
        return {"ok": False, "error": f"Connection failed: {str(e)[:180]}", "latencyMs": latency_ms, "models": []}

    latency_ms = int((time.time() - t0) * 1000)
    try:
        payload = json.loads(raw_data)
    except Exception:
        return {"ok": False, "error": "Invalid JSON returned from /models endpoint.", "latencyMs": latency_ms, "models": []}

    raw_items: List[Dict[str, Any]] = []
    if isinstance(payload, list):
        raw_items = [x for x in payload if isinstance(x, dict)]
    elif isinstance(payload, dict):
        if isinstance(payload.get("data"), list):
            raw_items = [x for x in payload["data"] if isinstance(x, dict)]
        elif isinstance(payload.get("models"), list):
            raw_items = [x for x in payload["models"] if isinstance(x, dict)]

    discovered: List[Dict[str, Any]] = []
    seen = set()

    for item in raw_items:
        raw_id = str(item.get("id") or item.get("name") or "").strip()
        if not raw_id:
            continue
        clean_id = raw_id.removeprefix("models/") if protocol == "google" else raw_id
        if not is_chat_model(clean_id):
            continue

        if protocol == "google":
            methods = item.get("supportedGenerationMethods")
            if isinstance(methods, list) and "generateContent" not in methods:
                continue

        # Keep clean model IDs without artificial prefixes so they match upstream APIs directly
        model_id = clean_id

        if model_id in seen:
            continue
        seen.add(model_id)

        specs = get_model_specs(clean_id)
        ctx_win = (
            item.get("context_length")
            or item.get("context_window")
            or item.get("inputTokenLimit")
            or specs["contextWindow"]
        )
        in_price = 0 if is_local else specs["inputPrice"]
        out_price = 0 if is_local else specs["outputPrice"]

        discovered.append(
            {
                "id": model_id,
                "label": str(item.get("displayName") or clean_id).strip(),
                "provider": provider or "custom",
                "contextWindow": int(ctx_win) if isinstance(ctx_win, (int, float)) and ctx_win > 0 else 128000,
                "inputPrice": in_price,
                "outputPrice": out_price,
            }
        )

    if protocol == "google":
        has_concrete_flash = any(
            m["id"].startswith(("gemini-3", "gemini-2.5")) and "flash" in m["id"]
            for m in discovered
        )
        has_concrete_pro = any(
            m["id"].startswith(("gemini-3", "gemini-2.5")) and "pro" in m["id"]
            for m in discovered
        )
        if has_concrete_flash or has_concrete_pro:
            discovered = [
                m for m in discovered
                if not (has_concrete_flash and m["id"] == "gemini-flash-latest")
                and not (has_concrete_pro and m["id"] == "gemini-pro-latest")
                and m["id"] not in ("gemini-2.0-flash", "gemini-2.0-flash-lite")
            ]
        discovered.sort(key=lambda m: _gemini_priority_score(m["id"]))

    return {
        "ok": True,
        "latencyMs": latency_ms,
        "presetId": preset_id or provider,
        "provider": provider or "custom",
        "baseUrl": norm_base,
        "protocol": protocol,
        "models": discovered[:200],
    }


def _is_permanent_model_error(status_code: int, message: str) -> bool:
    """Distinguish permanent entitlement/quota errors from transient rate limits."""
    if status_code in (403, 404):
        return True
    lower = (message or "").lower()
    if status_code == 429 and ("limit: 0" in lower or "limit\":0" in lower or "quota exceeded" in lower and "free_tier" in lower and "0" in lower):
        return True
    if status_code == 400 and any(
        phrase in lower
        for phrase in ("no longer available", "not found", "not supported", "does not have access")
    ):
        return True
    return False


def _probe_single_model_access(
    *,
    model_id: str,
    protocol: str,
    provider: str,
    api_key: str,
    base_url: str,
) -> Dict[str, Any]:
    """Send a minimal 1-token request to verify whether the API key can actually call `model_id`."""
    clean_id = model_id.removeprefix("custom:").removeprefix("models/")
    t0 = time.time()
    headers: Dict[str, str] = {
        "Content-Type": "application/json",
        "Connection": "close",
        "User-Agent": "Holocron-Backend/1.0",
    }

    if protocol == "google" or provider == "google":
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{urllib.parse.quote(clean_id)}:generateContent"
        )
        headers["x-goog-api-key"] = api_key
        body = {
            "contents": [{"role": "user", "parts": [{"text": "hi"}]}],
            "generationConfig": {"maxOutputTokens": 1},
        }
    elif protocol == "anthropic" or provider == "anthropic":
        url = "https://api.anthropic.com/v1/messages"
        headers["x-api-key"] = api_key
        headers["anthropic-version"] = "2023-06-01"
        body = {
            "model": clean_id,
            "max_tokens": 1,
            "messages": [{"role": "user", "content": "hi"}],
        }
    else:
        url = _resolve_openai_chat_url(provider, base_url)
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        body = {
            "model": clean_id,
            "max_tokens": 1,
            "messages": [{"role": "user", "content": "hi"}],
        }

    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=12, context=SSL_CONTEXT):
            pass
        return {
            "id": model_id,
            "accessible": True,
            "permanent": False,
            "status": 200,
            "latencyMs": int((time.time() - t0) * 1000),
        }
    except urllib.error.HTTPError as e:
        raw = ""
        try:
            raw = e.read().decode("utf-8", errors="replace")
        except Exception:
            pass
        err_msg = _extract_error_message(raw, e.code)
        permanent = _is_permanent_model_error(e.code, raw + " " + err_msg)
        return {
            "id": model_id,
            "accessible": False if permanent else None,
            "permanent": permanent,
            "status": e.code,
            "reason": err_msg[:180],
            "latencyMs": int((time.time() - t0) * 1000),
        }
    except Exception as e:
        return {
            "id": model_id,
            "accessible": None,
            "permanent": False,
            "status": 0,
            "reason": str(e)[:140],
            "latencyMs": int((time.time() - t0) * 1000),
        }


def probe_model_access(
    *,
    provider: str,
    protocol: str,
    api_key: str,
    base_url: str,
    model_ids: List[str],
    max_models: int = 15,
) -> Dict[str, Any]:
    """
    Opt-in live probe for a bounded shortlist of candidate models (max 15).
    Returns per-model accessibility so callers can auto-hide permanently unavailable models
    without touching transient rate-limited ones.
    """
    unique_ids = []
    if protocol not in ("google", "anthropic") and provider not in ("google", "anthropic"):
        url_error = validate_outbound_base_url(base_url)
        if url_error:
            return {"ok": False, "error": url_error, "results": [], "accessibleIds": [], "hideIds": []}
    for mid in model_ids:
        clean = str(mid or "").strip()
        if clean and clean not in unique_ids:
            unique_ids.append(clean)
    targets = unique_ids[: max(1, min(20, max_models))]

    results: List[Dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = {
            pool.submit(
                _probe_single_model_access,
                model_id=mid,
                protocol=protocol,
                provider=provider,
                api_key=api_key,
                base_url=base_url,
            ): mid
            for mid in targets
        }
        for fut in as_completed(futures):
            results.append(fut.result())

    # Preserve input ordering
    order = {mid: i for i, mid in enumerate(targets)}
    results.sort(key=lambda r: order.get(r["id"], 999))

    accessible_ids = [r["id"] for r in results if r["accessible"] is True]
    hide_ids = [r["id"] for r in results if r["permanent"] is True]
    return {
        "ok": True,
        "testedCount": len(results),
        "accessibleIds": accessible_ids,
        "hideIds": hide_ids,
        "results": results,
    }


def _probe_ollama_native_tags(norm_base: str, t0: float) -> Dict[str, Any]:
    root = norm_base.removesuffix("/v1").rstrip("/")
    tags_url = f"{root}/api/tags"
    req = urllib.request.Request(tags_url, headers={"Accept": "application/json"}, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=8, context=SSL_CONTEXT) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="replace"))
        latency_ms = int((time.time() - t0) * 1000)
        models = []
        for m in payload.get("models") or []:
            name = str(m.get("name") or m.get("model") or "").strip()
            if not name:
                continue
            specs = get_model_specs(name)
            models.append(
                {
                    "id": name,
                    "label": name,
                    "provider": "custom",
                    "contextWindow": specs["contextWindow"],
                    "inputPrice": 0,
                    "outputPrice": 0,
                }
            )
        return {
            "ok": True,
            "latencyMs": latency_ms,
            "presetId": "local",
            "provider": "custom",
            "providerName": "Local Server",
            "baseUrl": norm_base,
            "protocol": "openai-compat",
            "models": models,
        }
    except Exception as e:
        latency_ms = int((time.time() - t0) * 1000)
        return {"ok": False, "error": f"Ollama unreachable: {str(e)[:140]}", "latencyMs": latency_ms, "models": []}


def _sanitize_title(raw: str, max_len: int = 44) -> str:
    """Clean model-generated chat title: single line, no quotes, markdown, or trailing punctuation."""
    cleaned = (raw or "").strip().splitlines()[0] if (raw or "").strip() else ""
    cleaned = re.sub(r"^(?:title|topic)\s*:\s*", "", cleaned, flags=re.IGNORECASE).strip()
    cleaned = re.sub(r"^[#*`\-\s\"'“”‘’]+", "", cleaned)
    cleaned = re.sub(r"[#*`\"'“”‘’.!?:;,\s]+$", "", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned)
    if len(cleaned) > max_len:
        cleaned = cleaned[:max_len].rsplit(" ", 1)[0].strip() or cleaned[:max_len].strip()
    return cleaned


def generate_conversation_title(
    *,
    provider: str,
    model: str,
    api_key: str,
    base_url: Optional[str],
    user_message: str,
    assistant_message: str = "",
) -> str:
    """
    Generate a concise 3–5 word conversation title using the active endpoint.
    Uses thinking_enabled=False, max_tokens=28, temperature=0.2 for speed & minimal cost.
    Falls back to a cleaned slice of the user message on error.
    """
    fallback = _sanitize_title(user_message, max_len=36) or "New Chat"
    snippet_user = (user_message or "").strip()[:400]
    snippet_asst = (assistant_message or "").strip()[:400]
    if not snippet_user:
        return fallback

    prompt_parts = [f"User: {snippet_user}"]
    if snippet_asst:
        prompt_parts.append(f"Assistant: {snippet_asst}")
    user_prompt = "\n".join(prompt_parts)

    def _attempt(disable_thinking: bool) -> Optional[str]:
        collected: List[str] = []
        try:
            for event_line in stream_chat_completion(
                provider=provider,
                model=model,
                api_key=api_key,
                base_url=base_url,
                messages=[{"role": "user", "content": user_prompt}],
                system_prompt=(
                    "Write a concise 3 to 5 word title summarizing this conversation in Title Case. "
                    "Output ONLY the title. No quotes, no punctuation, no markdown, no explanations."
                ),
                temperature=0.2,
                max_tokens=64,
                thinking_enabled=False if disable_thinking else None,
            ):
                if not event_line.startswith("data:"):
                    continue
                data_str = event_line[5:].strip()
                if not data_str or data_str == "[DONE]":
                    continue
                try:
                    evt = json.loads(data_str)
                except Exception:
                    continue
                if evt.get("type") == "text-delta" and isinstance(evt.get("text"), str):
                    collected.append(evt["text"])
                elif evt.get("type") == "error":
                    return None
        except Exception:
            return None
        candidate = _sanitize_title("".join(collected))
        return candidate if len(candidate) >= 2 else None

    title = _attempt(disable_thinking=True)
    if title is None:
        title = _attempt(disable_thinking=False)
    return title if title is not None else fallback


def stream_chat_completion(
    *,
    model: str,
    provider: Optional[str],
    api_key: str,
    base_url: Optional[str],
    messages: List[Dict[str, str]],
    system_prompt: str,
    temperature: Optional[float] = None,
    max_tokens: Optional[int] = None,
    thinking_enabled: Optional[bool] = None,
    memories_used: int = 0,
    rag_chunks_used: int = 0,
    rag_sources: Optional[List[Dict[str, Any]]] = None,
    was_compacted: bool = False,
) -> Generator[str, None, None]:
    """
    Streams SSE events from any configured Cloud BYOK or Local LLM provider.
    """
    started_at = time.time()
    first_token_at: Optional[float] = None
    streamed_chars = 0
    reasoning_chars = 0

    resolved_provider = provider or detect_provider_for_model(model, base_url)
    if resolved_provider not in ("google", "anthropic") and base_url:
        url_error = validate_outbound_base_url(base_url)
        if url_error:
            yield f"data: {json.dumps({'type': 'error', 'errorText': url_error})}\n\n"
            return
    clean_model = model.removeprefix("custom:").removeprefix("custom/").removeprefix("models/")
    specs = get_model_specs(clean_model)
    context_window = int(specs.get("contextWindow") or 128000)

    estimated_prompt_tokens = estimate_text_tokens(system_prompt) + sum(
        estimate_text_tokens(m.get("content", "")) + 4 for m in messages
    )

    raw_input_tokens: Optional[int] = None
    raw_output_tokens: Optional[int] = None
    raw_reasoning_tokens: Optional[int] = None

    try:
        if resolved_provider == "google" and not (base_url and "openai" in base_url.lower()):
            gen = _stream_google_gemini(
                model_id=clean_model,
                api_key=api_key,
                messages=messages,
                system_prompt=system_prompt,
                temperature=temperature,
                max_tokens=max_tokens,
                thinking_enabled=thinking_enabled,
            )
        elif resolved_provider == "anthropic":
            gen = _stream_anthropic(
                model_id=clean_model,
                api_key=api_key,
                messages=messages,
                system_prompt=system_prompt,
                temperature=temperature,
                max_tokens=max_tokens,
            )
        else:
            gen = _stream_openai_compatible(
                provider=resolved_provider,
                model_id=clean_model,
                api_key=api_key,
                base_url=base_url,
                messages=messages,
                system_prompt=system_prompt,
                temperature=temperature,
                max_tokens=max_tokens,
            )

        for event in gen:
            ev_type = event.get("type")
            if ev_type in ("text-delta", "reasoning-delta"):
                if first_token_at is None:
                    first_token_at = time.time()
                txt = str(event.get("text") or "")
                if ev_type == "text-delta":
                    streamed_chars += len(txt)
                else:
                    reasoning_chars += len(txt)
                yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
            elif ev_type == "raw-usage":
                if isinstance(event.get("inputTokens"), int) and event["inputTokens"] > 0:
                    raw_input_tokens = event["inputTokens"]
                if isinstance(event.get("outputTokens"), int) and event["outputTokens"] > 0:
                    raw_output_tokens = event["outputTokens"]
                if isinstance(event.get("reasoningTokens"), int) and event["reasoningTokens"] > 0:
                    raw_reasoning_tokens = event["reasoningTokens"]
            elif ev_type == "error":
                yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
                return

        finished_at = time.time()
        response_time_ms = max(1, int((finished_at - started_at) * 1000))
        ttft_ms = max(1, int((first_token_at - started_at) * 1000)) if first_token_at else None
        gen_window_sec = (
            max(0.05, finished_at - first_token_at)
            if first_token_at
            else max(0.05, response_time_ms / 1000.0)
        )

        is_estimated = raw_input_tokens is None or raw_output_tokens is None
        input_tokens = raw_input_tokens if (raw_input_tokens and raw_input_tokens > 0) else estimated_prompt_tokens
        output_tokens = (
            raw_output_tokens
            if (raw_output_tokens and raw_output_tokens > 0)
            else max(1, int(round((streamed_chars + reasoning_chars) / 3.8)))
        )
        reasoning_tokens = (
            raw_reasoning_tokens
            if (raw_reasoning_tokens and raw_reasoning_tokens > 0)
            else (max(1, int(round(reasoning_chars / 3.8))) if reasoning_chars > 0 else None)
        )
        total_tokens = input_tokens + output_tokens
        tokens_per_second = round(output_tokens / gen_window_sec, 2)
        context_percent = (
            round(min(100.0, (total_tokens / context_window) * 100.0), 2)
            if context_window > 0
            else 0.0
        )
        cost_usd = estimate_cost_usd(
            clean_model,
            input_tokens,
            output_tokens,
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
            "model": clean_model,
        }
        if reasoning_tokens:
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

        yield f"data: {json.dumps({'type': 'usage', 'usage': usage_payload}, ensure_ascii=False)}\n\n"
    except Exception as exc:
        yield f"data: {json.dumps({'type': 'error', 'error': f'Backend stream error: {str(exc)[:240]}'}, ensure_ascii=False)}\n\n"


def _resolve_gemini_fallback_chain(requested_model: str, error_body: str, api_key: str) -> List[str]:
    """
    Build an ordered list of verified Gemini fallback models by querying
    `ModelService.ListModels` (`GET /v1beta/models`) for the user's API key.
    Never guesses hardcoded model names that don't exist in ListModels.
    """
    candidates: List[str] = []

    # 1. Query the user's live `/v1beta/models` list FIRST so we know which models actually exist
    live_ids: List[str] = []
    try:
        probe = verify_endpoint_and_discover_models("google", "google", api_key, "", is_local=False)
        for m in probe.get("models") or []:
            mid = str(m.get("id") or "").removeprefix("models/")
            if mid and mid not in live_ids:
                live_ids.append(mid)
    except Exception:
        pass

    # 2. If Google's error message recommended a specific model (`models/xyz`), include it if valid
    suggested = re.findall(r"models/([a-zA-Z0-9._-]+)", error_body or "")
    for s in suggested:
        clean_s = s.strip().rstrip(".,;")
        if clean_s and clean_s != requested_model and clean_s not in candidates:
            if not live_ids or clean_s in live_ids:
                candidates.append(clean_s)

    # 3. Add all verified live models from ModelService.ListModels
    for mid in live_ids:
        if mid != requested_model and mid not in candidates:
            candidates.append(mid)

    # 4. Safe evergreen aliases only if ListModels couldn't be reached
    if not candidates:
        for fallback in ("gemini-flash-latest", "gemini-pro-latest", "gemini-2.5-pro"):
            if fallback != requested_model and fallback not in candidates:
                candidates.append(fallback)

    return candidates[:8]


def _stream_google_gemini(
    *,
    model_id: str,
    api_key: str,
    messages: List[Dict[str, str]],
    system_prompt: str,
    temperature: Optional[float] = None,
    max_tokens: Optional[int] = None,
    thinking_enabled: Optional[bool] = None,
) -> Generator[Dict[str, Any], None, None]:
    """
    Stream from Google Gemini `/v1beta/models/{model}:streamGenerateContent?alt=sse`.
    Includes automatic self-healing fallback across live `ModelService.ListModels` models.
    """
    clean_id = model_id.removeprefix("models/")
    merged_msgs = _merge_consecutive_roles([m for m in messages if m.get("role") != "system"])
    extra_sys = [m["content"] for m in messages if m.get("role") == "system" and m.get("content")]
    full_system = "\n\n".join([system_prompt, *extra_sys]).strip()

    contents = []
    for m in merged_msgs:
        gemini_role = "model" if m["role"] == "assistant" else "user"
        parts: List[Dict[str, Any]] = []
        for img in m.get("images") or []:
            if isinstance(img, dict) and img.get("data") and img.get("mediaType"):
                parts.append({
                    "inlineData": {
                        "mimeType": img["mediaType"],
                        "data": img["data"],
                    }
                })
        for doc in m.get("documents") or []:
            if isinstance(doc, dict) and doc.get("data") and doc.get("mediaType"):
                parts.append({
                    "inlineData": {
                        "mimeType": doc["mediaType"],
                        "data": doc["data"],
                    }
                })
        if m.get("content"):
            parts.append({"text": m["content"]})
        if not parts:
            continue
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

    payload_bytes = json.dumps(payload).encode("utf-8")

    def _open_gemini_stream(target_model: str, timeout_s: int = 35):
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{urllib.parse.quote(target_model)}:streamGenerateContent?alt=sse"
        )
        req = urllib.request.Request(
            url,
            data=payload_bytes,
            headers={
                "Content-Type": "application/json",
                "Accept": "text/event-stream",
                "Connection": "close",
                "x-goog-api-key": api_key,
                "User-Agent": "Holocron-Backend/1.0",
            },
            method="POST",
        )
        return urllib.request.urlopen(req, timeout=timeout_s, context=SSL_CONTEXT)

    resp = None
    initial_error_msg = ""

    try:
        resp = _open_gemini_stream(clean_id, timeout_s=35)
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = e.read().decode("utf-8", errors="replace")
        except Exception:
            pass
        initial_error_msg = _extract_error_message(body, e.code)

        lower_err = (body + " " + initial_error_msg).lower()
        if e.code in (400, 404) and any(
            phrase in lower_err
            for phrase in ("no longer available", "not found", "not supported", "update your code to use")
        ):
            for fallback_model in _resolve_gemini_fallback_chain(clean_id, body, api_key):
                try:
                    resp = _open_gemini_stream(fallback_model, timeout_s=35)
                    break
                except Exception:
                    continue

        if resp is None:
            yield {"type": "error", "error": f"Gemini API Error: {initial_error_msg}"}
            return
    except TimeoutError:
        yield {
            "type": "error",
            "error": f"Gemini timed out on '{clean_id}' after 35s. Google's '-latest' alias or thinking models can stall under load — try picking a specific Flash/Lite model in the picker and retry.",
        }
        return
    except Exception as e:
        err_str = str(e)
        if "timed out" in err_str.lower():
            yield {
                "type": "error",
                "error": f"Gemini timed out on '{clean_id}' after 35s. Google's '-latest' alias or thinking models can stall under load — try picking a specific Flash/Lite model in the picker and retry.",
            }
            return
        yield {"type": "error", "error": f"Gemini connection error: {err_str[:200]}"}
        return

    emitted_any_text = False
    last_finish_reason = ""
    try:
        with resp:
            for raw_line in resp:
                line = raw_line.decode("utf-8", errors="replace").strip()
                if not line or not line.startswith("data:"):
                    continue
                data_str = line[5:].strip()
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
    except Exception as e:
        yield {"type": "error", "error": f"Gemini stream interrupted: {str(e)[:200]}"}


def _stream_anthropic(
    *,
    model_id: str,
    api_key: str,
    messages: List[Dict[str, str]],
    system_prompt: str,
    temperature: Optional[float] = None,
    max_tokens: Optional[int] = None,
) -> Generator[Dict[str, Any], None, None]:
    """Stream from Anthropic `/v1/messages`."""
    url = "https://api.anthropic.com/v1/messages"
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
                    "source": {
                        "type": "base64",
                        "media_type": img["mediaType"],
                        "data": img["data"],
                    },
                }
                for img in imgs
                if isinstance(img, dict) and img.get("data") and img.get("mediaType")
            ]
            for doc in docs:
                if isinstance(doc, dict) and doc.get("data") and doc.get("mediaType"):
                    blocks.append({
                        "type": "document",
                        "source": {
                            "type": "base64",
                            "media_type": doc["mediaType"],
                            "data": doc["data"],
                        },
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

    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Accept": "text/event-stream",
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
            "User-Agent": "Holocron-Backend/1.0",
        },
        method="POST",
    )

    in_tokens = 0
    out_tokens = 0

    try:
        with urllib.request.urlopen(req, timeout=90, context=SSL_CONTEXT) as resp:
            for raw_line in resp:
                line = raw_line.decode("utf-8", errors="replace").strip()
                if not line or not line.startswith("data:"):
                    continue
                data_str = line[5:].strip()
                if not data_str or data_str == "[DONE]":
                    continue
                try:
                    event = json.loads(data_str)
                except Exception:
                    continue

                ev_type = event.get("type")
                if ev_type == "message_start":
                    msg_usage = (event.get("message") or {}).get("usage") or {}
                    if isinstance(msg_usage.get("input_tokens"), int):
                        in_tokens = msg_usage["input_tokens"]
                elif ev_type == "content_block_delta":
                    delta = event.get("delta") or {}
                    d_type = delta.get("type")
                    if d_type == "text_delta" and delta.get("text"):
                        yield {"type": "text-delta", "text": str(delta["text"])}
                    elif d_type == "thinking_delta" and delta.get("thinking"):
                        yield {"type": "reasoning-delta", "text": str(delta["thinking"])}
                elif ev_type == "message_delta":
                    usage = event.get("usage") or {}
                    if isinstance(usage.get("output_tokens"), int):
                        out_tokens = usage["output_tokens"]
                    yield {
                        "type": "raw-usage",
                        "inputTokens": in_tokens,
                        "outputTokens": out_tokens,
                    }
                elif ev_type == "error":
                    err_obj = event.get("error") or {}
                    yield {"type": "error", "error": f"Anthropic Error: {err_obj.get('message', 'Stream failed')}"}
                    return
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = e.read().decode("utf-8", errors="replace")
        except Exception:
            pass
        yield {"type": "error", "error": f"Anthropic API Error: {_extract_error_message(body, e.code)}"}


def _resolve_openai_chat_url(provider: str, base_url: Optional[str]) -> str:
    if base_url and base_url.strip():
        norm = normalize_base_url(base_url)
        if norm.endswith("/chat/completions"):
            return norm
        if norm.endswith(("/v1", "/v4")):
            return f"{norm}/chat/completions"
        if is_local_url(norm) and not norm.endswith("/v1"):
            return f"{norm}/v1/chat/completions"
        return f"{norm}/chat/completions"

    if provider == "openrouter":
        return "https://openrouter.ai/api/v1/chat/completions"
    if provider == "groq":
        return "https://api.groq.com/openai/v1/chat/completions"
    if provider == "xai":
        return "https://api.x.ai/v1/chat/completions"
    if provider == "openai":
        return "https://api.openai.com/v1/chat/completions"
    return "http://localhost:11434/v1/chat/completions"


def _stream_openai_compatible(
    *,
    provider: str,
    model_id: str,
    api_key: str,
    base_url: Optional[str],
    messages: List[Dict[str, str]],
    system_prompt: str,
    temperature: Optional[float] = None,
    max_tokens: Optional[int] = None,
) -> Generator[Dict[str, Any], None, None]:
    """
    Stream from OpenAI or any OpenAI-compatible endpoint.
    """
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
                        "image_url": {
                            "url": f"data:{img['mediaType']};base64,{img['data']}",
                        },
                    })
            formatted_messages.append({"role": m["role"], "content": blocks})
        else:
            formatted_messages.append({"role": m["role"], "content": text_content})
    full_messages = formatted_messages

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

    def _open_stream(include_stream_options: bool):
        body: Dict[str, Any] = {
            "model": model_id,
            "messages": full_messages,
            "stream": True,
        }
        if temperature is not None:
            body["temperature"] = temperature
        if max_tokens is not None:
            body["max_tokens"] = max_tokens
        if include_stream_options and not is_local_url(target_url):
            body["stream_options"] = {"include_usage": True}
        req = urllib.request.Request(
            target_url,
            data=json.dumps(body).encode("utf-8"),
            headers=headers,
            method="POST",
        )
        return urllib.request.urlopen(req, timeout=90, context=SSL_CONTEXT)

    resp = None
    try:
        try:
            resp = _open_stream(include_stream_options=True)
        except urllib.error.HTTPError as first_err:
            if first_err.code == 400:
                resp = _open_stream(include_stream_options=False)
            else:
                raise first_err

        with resp:
            for raw_line in resp:
                line = raw_line.decode("utf-8", errors="replace").strip()
                if not line or not line.startswith("data:"):
                    continue
                data_str = line[5:].strip()
                if not data_str or data_str == "[DONE]":
                    continue
                try:
                    chunk = json.loads(data_str)
                except Exception:
                    continue

                if isinstance(chunk.get("error"), dict):
                    err_msg = chunk["error"].get("message") or "Upstream stream error"
                    yield {"type": "error", "error": str(err_msg)}
                    return

                choices = chunk.get("choices")
                if isinstance(choices, list) and choices:
                    delta = choices[0].get("delta") or {}
                    reasoning_piece = delta.get("reasoning_content") or delta.get("reasoning")
                    if isinstance(reasoning_piece, str) and reasoning_piece:
                        yield {"type": "reasoning-delta", "text": reasoning_piece}
                    text_piece = delta.get("content")
                    if isinstance(text_piece, str) and text_piece:
                        yield {"type": "text-delta", "text": text_piece}

                usage = chunk.get("usage")
                if isinstance(usage, dict):
                    in_tok = usage.get("prompt_tokens") or usage.get("input_tokens")
                    out_tok = usage.get("completion_tokens") or usage.get("output_tokens")
                    details = usage.get("completion_tokens_details") or {}
                    r_tok = details.get("reasoning_tokens") if isinstance(details, dict) else None
                    yield {
                        "type": "raw-usage",
                        "inputTokens": int(in_tok) if isinstance(in_tok, int) else 0,
                        "outputTokens": int(out_tok) if isinstance(out_tok, int) else 0,
                        "reasoningTokens": int(r_tok) if isinstance(r_tok, int) else 0,
                    }
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = e.read().decode("utf-8", errors="replace")
        except Exception:
            pass
        yield {"type": "error", "error": f"{provider.upper()} API Error: {_extract_error_message(body, e.code)}"}
    except Exception as e:
        yield {"type": "error", "error": f"Connection to {target_url} failed: {str(e)[:200]}"}
