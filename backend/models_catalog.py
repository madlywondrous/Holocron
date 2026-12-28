"""
backend/models_catalog.py

Ported from Example/odysseus-dev:
- src/model_pricing.py (per-1M-token USD pricing & local endpoint detection)
- src/model_context.py (context window registry & token estimation)
- src/endpoint_resolver.py (provider detection, URL normalization, headers)
- routes/model_routes.py (curated model catalogs & non-chat model filtering)
"""

from __future__ import annotations

import ipaddress
import math
import re
from typing import Any, Dict, Optional, Tuple
from urllib.parse import urlparse

# ---------------------------------------------------------------------------
# Per-1M-token USD pricing: (input_price_per_1m, output_price_per_1m)
# ---------------------------------------------------------------------------
MODEL_PRICING: Dict[str, Tuple[float, float]] = {
    # --- Anthropic ---
    "claude-sonnet-4-5": (3.00, 15.00),
    "claude-sonnet-4": (3.00, 15.00),
    "claude-opus-4": (15.00, 75.00),
    "claude-haiku-4": (0.80, 4.00),
    "claude-3-7-sonnet": (3.00, 15.00),
    "claude-3.7-sonnet": (3.00, 15.00),
    "claude-3-5-sonnet": (3.00, 15.00),
    "claude-3.5-sonnet": (3.00, 15.00),
    "claude-3-5-haiku": (0.80, 4.00),
    "claude-3.5-haiku": (0.80, 4.00),
    "claude-3-opus": (15.00, 75.00),
    "claude-3-sonnet": (3.00, 15.00),
    "claude-3-haiku": (0.25, 1.25),
    # --- OpenAI ---
    "gpt-5": (2.00, 8.00),
    "gpt-4.1-mini": (0.40, 1.60),
    "gpt-4.1-nano": (0.10, 0.40),
    "gpt-4.1": (2.00, 8.00),
    "gpt-4o-mini": (0.15, 0.60),
    "gpt-4o": (2.50, 10.00),
    "gpt-4-turbo": (10.00, 30.00),
    "o1-mini": (3.00, 12.00),
    "o1-pro": (150.0, 600.0),
    "o1": (15.00, 60.00),
    "o3-mini": (1.10, 4.40),
    "o3": (2.00, 8.00),
    "o4-mini": (1.10, 4.40),
    # --- DeepSeek ---
    "deepseek-chat": (0.27, 1.10),
    "deepseek-coder": (0.27, 1.10),
    "deepseek-reasoner": (0.55, 2.19),
    "deepseek-r1": (0.55, 2.19),
    "deepseek-v3": (0.27, 1.10),
    # --- Google Gemini ---
    "gemini-3.8-flash": (0.15, 0.60),
    "gemini-3.1-pro": (1.25, 10.00),
    "gemini-3.1-flash": (0.15, 0.60),
    "gemini-3-pro": (1.25, 10.00),
    "gemini-3-flash": (0.15, 0.60),
    "gemini-pro-latest": (1.25, 10.00),
    "gemini-flash-latest": (0.15, 0.60),
    "gemini-2.5-pro": (1.25, 10.00),
    "gemini-2.5-flash": (0.15, 0.60),
    "gemma-3": (0.10, 0.10),
    # --- Mistral ---
    "mistral-large": (2.00, 6.00),
    "mistral-medium": (2.00, 6.00),
    "mistral-small": (0.20, 0.60),
    "mistral-nemo": (0.15, 0.15),
    "mixtral": (0.24, 0.24),
    "codestral": (0.30, 0.90),
    "pixtral": (2.00, 6.00),
    # --- xAI ---
    "grok-4": (3.00, 15.00),
    "grok-3-mini": (0.30, 0.50),
    "grok-3": (3.00, 15.00),
    "grok-2": (2.00, 10.00),
    # --- Meta / Groq ---
    "llama-4": (0.20, 0.20),
    "llama-3.3": (0.20, 0.20),
    "llama-3.2": (0.20, 0.20),
    "llama-3.1": (0.20, 0.20),
    "llama3-70b": (0.59, 0.79),
    "llama3-8b": (0.05, 0.08),
    "llama-3": (0.20, 0.20),
    # --- Qwen ---
    "qwen3": (0.30, 1.20),
    "qwen2.5": (0.30, 1.20),
    "qwq": (0.30, 1.20),
    # --- Perplexity ---
    "sonar-pro": (3.00, 15.00),
    "sonar": (1.00, 1.00),
    # --- Z.AI / GLM ---
    "glm-4": (0.50, 0.50),
    # --- Nvidia ---
    "nemotron": (0.30, 1.20),
}

# ---------------------------------------------------------------------------
# Known Context Windows (tokens)
# ---------------------------------------------------------------------------
DEFAULT_CONTEXT_WINDOW = 128000

KNOWN_CONTEXT_WINDOWS: Dict[str, int] = {
    "claude-sonnet-4": 200000,
    "claude-opus-4": 200000,
    "claude-haiku-4": 200000,
    "claude-3-7-sonnet": 200000,
    "claude-3.7-sonnet": 200000,
    "claude-3-5-sonnet": 200000,
    "claude-3.5-sonnet": 200000,
    "claude-3-5-haiku": 200000,
    "claude-3.5-haiku": 200000,
    "claude-3-opus": 200000,
    "claude-3-sonnet": 200000,
    "claude-3-haiku": 200000,
    "gpt-5": 400000,
    "gpt-4.1": 1047576,
    "gpt-4.1-mini": 1047576,
    "gpt-4.1-nano": 1047576,
    "gpt-4o": 128000,
    "gpt-4o-mini": 128000,
    "gpt-4-turbo": 128000,
    "o1-mini": 128000,
    "o1-pro": 200000,
    "o1": 200000,
    "o3-mini": 200000,
    "o3": 200000,
    "o4-mini": 200000,
    "deepseek-chat": 64000,
    "deepseek-coder": 64000,
    "deepseek-reasoner": 64000,
    "deepseek-r1": 64000,
    "deepseek-v3": 64000,
    "gemini-3.8-flash": 1048576,
    "gemini-3.1-pro": 1048576,
    "gemini-3.1-flash": 1048576,
    "gemini-3-pro": 1048576,
    "gemini-3-flash": 1048576,
    "gemini-pro-latest": 1048576,
    "gemini-flash-latest": 1048576,
    "gemini-2.5-pro": 1048576,
    "gemini-2.5-flash": 1048576,
    "gemma-3": 128000,
    "gemma-2": 32768,
    "mistral-large": 128000,
    "mistral-medium": 32000,
    "mistral-small": 32000,
    "mixtral": 32768,
    "codestral": 32000,
    "pixtral": 128000,
    "grok-4": 131072,
    "grok-3": 131072,
    "grok-2": 131072,
    "llama-4": 1048576,
    "llama-3.3": 131072,
    "llama-3.2": 131072,
    "llama-3.1": 131072,
    "llama3-70b": 8192,
    "llama3-8b": 8192,
    "llama-3": 131072,
    "qwen3": 131072,
    "qwen2.5": 131072,
    "qwq": 32768,
    "sonar-pro": 200000,
    "sonar": 128000,
    "glm-4": 128000,
    "nemotron": 131072,
}

# Non-chat or deprecated/legacy model substrings to filter out during `/models` discovery
NON_CHAT_PATTERNS = (
    "dall-e",
    "tts",
    "whisper",
    "text-embedding",
    "embedding",
    "davinci",
    "babbage",
    "moderation",
    "omni-moderation",
    "sora",
    "gpt-image",
    "chatgpt-image",
    "arctic-embed",
    "nv-embed",
    "embed",
    "-realtime",
    "-transcribe",
    "content-safety",
    "-safety",
    "-reward",
    "rerank",
    "stable-diffusion",
    "imagen",
    "veo",
    "aqa",
    "bge",
    "llama-guard",
    "gpt-audio",
    "gpt-3.5-turbo-instruct",
    "gemini-1.0",
    "gemini-1.5",
    "gemini-pro-vision",
    "chat-bison",
    "text-bison",
    "robotics",
    "computer-use",
    "image-generation",
    "image-preview",
    "preview-tts",
    "native-audio",
    "audio",
    "-exp",
    "experimental",
    "-tuning",
    "deep-research",
    "learnlm",
    "dialog",
    "lyria",
    "nano-banana",
)

# Snapshot/version suffixes that clutter pickers (e.g. -001, -002, -2025-04-14, -04-2025)
_SNAPSHOT_SUFFIX_RE = re.compile(r"(?:-\d{3}|-\d{4}-\d{2}-\d{2}|-\d{2}-\d{4})$")


def is_chat_model(model_id: str) -> bool:
    if not isinstance(model_id, str) or not model_id.strip():
        return False
    lower = model_id.lower().strip()
    if any(pat in lower for pat in NON_CHAT_PATTERNS):
        return False
    if _SNAPSHOT_SUFFIX_RE.search(lower):
        return False
    return True


def match_model_key(model_id: str, keys) -> Optional[str]:
    n = (model_id or "").lower()
    best: Optional[str] = None
    for key in keys:
        if key in n and (best is None or len(key) > len(best)):
            best = key
    return best


def get_model_specs(model_id: str) -> Dict[str, Any]:
    price_key = match_model_key(model_id, MODEL_PRICING.keys())
    ctx_key = match_model_key(model_id, KNOWN_CONTEXT_WINDOWS.keys())
    in_price, out_price = MODEL_PRICING[price_key] if price_key else (None, None)
    ctx_window = KNOWN_CONTEXT_WINDOWS[ctx_key] if ctx_key else DEFAULT_CONTEXT_WINDOW
    return {
        "contextWindow": ctx_window,
        "inputPrice": in_price,
        "outputPrice": out_price,
    }


def is_local_url(url: Optional[str]) -> bool:
    if not url:
        return False
    try:
        parsed = urlparse(str(url))
        host = (parsed.hostname or "").lower()
    except Exception:
        return False
    if not host:
        return False
    if host in {"localhost", "127.0.0.1", "0.0.0.0", "::1", "host.docker.internal"} or host.endswith(".local"):
        return True
    try:
        ip = ipaddress.ip_address(host)
        return ip.is_private or ip.is_loopback or ip in ipaddress.ip_network("100.64.0.0/10")
    except ValueError:
        return "." not in host


def estimate_cost_usd(
    model_id: str,
    input_tokens: int,
    output_tokens: int,
    provider: Optional[str] = None,
    base_url: Optional[str] = None,
) -> Optional[float]:
    if is_local_url(base_url):
        return 0.0
    key = match_model_key(model_id, MODEL_PRICING.keys())
    if not key:
        return 0.0 if provider == "custom" and not base_url else None
    in_price, out_price = MODEL_PRICING[key]
    in_tok = max(0, int(input_tokens or 0))
    out_tok = max(0, int(output_tokens or 0))
    return round((in_tok * in_price + out_tok * out_price) / 1_000_000, 6)


def estimate_text_tokens(text: Any) -> int:
    s = text if isinstance(text, str) else str(text or "")
    if not s:
        return 0
    dense = sum(1 for ch in s if ord(ch) > 127)
    return max(1, dense + math.ceil((len(s) - dense) / 3.8))


def normalize_base_url(raw_url: str) -> str:
    u = (raw_url or "").strip()
    if not u:
        return ""
    if not re.match(r"^https?://", u, re.I):
        if u.startswith("localhost") or u.startswith("127.0.0.1") or u.startswith("0.0.0.0"):
            u = "http://" + u
        else:
            u = "https://" + u
    u = u.rstrip("/")
    for suffix in (
        "/v1/models",
        "/v1/chat/completions",
        "/v1/completions",
        "/v1/messages",
        "/v1/responses",
    ):
        if u.lower().endswith(suffix):
            u = u[: -len(suffix)] + "/v1"
            break
    for suffix in (
        "/models",
        "/chat/completions",
        "/completions",
        "/messages",
        "/responses",
        "/api/chat",
        "/api/tags",
        "/api/generate",
    ):
        if u.lower().endswith(suffix):
            u = u[: -len(suffix)].rstrip("/")
            break
    return u


def detect_provider_for_model(model_id: str, base_url: Optional[str] = None) -> str:
    b = (base_url or "").lower()
    if "generativelanguage.googleapis.com" in b:
        return "google"
    if "anthropic.com" in b:
        return "anthropic"
    if "openrouter.ai" in b:
        return "openrouter"
    if "groq.com" in b:
        return "groq"
    if "api.x.ai" in b:
        return "xai"
    if "api.openai.com" in b:
        return "openai"

    raw = (model_id or "").strip()
    if raw.startswith("custom:") or raw.startswith("custom/"):
        return "custom"
    lower = raw.lower().removeprefix("models/")
    if lower.startswith(("gemini-", "gemma-", "learnlm")):
        return "google"
    if lower.startswith(("gpt-", "o1", "o3", "o4", "chatgpt-")):
        return "openai"
    if lower.startswith("claude-"):
        return "anthropic"
    if lower.startswith("grok-"):
        return "xai"
    if lower.startswith(("llama-3.3-", "llama-3.1-", "llama3-", "mixtral-8x7b", "gemma2-9b", "deepseek-r1-distill-llama")):
        return "groq"
    if "/" in raw and not raw.startswith("accounts/fireworks"):
        if b and not any(h in b for h in ("openrouter.ai",)):
            return "custom"
        return "openrouter"
    return "custom"
