"""
Holocron audio transcription helper.

Uses the user's already-configured BYOK keys with zero extra Python dependencies:
- Groq: `whisper-large-v3-turbo` (fastest, generous free tier)
- OpenAI: `whisper-1`
- Google Gemini: `gemini-2.5-flash` (fallback `gemini-2.0-flash`) inline audio
- Custom OpenAI-compatible: `<base_url>/audio/transcriptions` (`whisper-1`)
"""

from __future__ import annotations

import base64
import json
import urllib.error
import urllib.request
import uuid
from typing import Any, Dict, Optional


def _build_multipart_body(
    *,
    fields: Dict[str, str],
    file_field: str,
    filename: str,
    content_type: str,
    file_bytes: bytes,
) -> tuple[bytes, str]:
    boundary = f"----HolocronBoundary{uuid.uuid4().hex}"
    chunks: list[bytes] = []

    for name, value in fields.items():
        chunks.append(f"--{boundary}\r\n".encode("utf-8"))
        chunks.append(
            f'Content-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode("utf-8")
        )

    chunks.append(f"--{boundary}\r\n".encode("utf-8"))
    chunks.append(
        (
            f'Content-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\n'
            f"Content-Type: {content_type}\r\n\r\n"
        ).encode("utf-8")
    )
    chunks.append(file_bytes)
    chunks.append(b"\r\n")
    chunks.append(f"--{boundary}--\r\n".encode("utf-8"))

    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def _transcribe_openai_compatible(
    *,
    url: str,
    api_key: str,
    model: str,
    audio_bytes: bytes,
    media_type: str,
    filename: str,
) -> Dict[str, Any]:
    body, content_type = _build_multipart_body(
        fields={
            "model": model,
            "response_format": "json",
            "temperature": "0",
            "prompt": "Software engineering, AI, LLMs, APIs, coding, and Holocron.",
        },
        file_field="file",
        filename=filename,
        content_type=media_type,
        file_bytes=audio_bytes,
    )
    headers = {
        "Content-Type": content_type,
        "Accept": "application/json",
        "User-Agent": "Holocron/0.1.0",
    }
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="replace"))
            text = str(payload.get("text") or "").strip()
            return {"ok": True, "text": text, "model": model}
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")[:300]
        try:
            parsed = json.loads(raw)
            msg = parsed.get("error", {}).get("message") if isinstance(parsed.get("error"), dict) else parsed.get("error")
        except Exception:
            msg = raw
        return {"ok": False, "error": f"Transcription failed ({err.code}): {msg or raw}"}
    except Exception as exc:
        return {"ok": False, "error": f"Transcription error: {str(exc)[:200]}"}


def _transcribe_gemini(
    *,
    api_key: str,
    audio_base64: str,
    media_type: str,
) -> Dict[str, Any]:
    clean_mime = media_type.split(";")[0].strip() or "audio/webm"
    last_error = "Gemini transcription failed."
    for model in ("gemini-2.5-flash", "gemini-2.0-flash"):
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}"
            f":generateContent?key={api_key}"
        )
        payload = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {
                            "text": (
                                "Output ONLY the exact spoken words from this audio verbatim, with natural punctuation. "
                                "Do NOT answer the question, summarize, translate, or add any commentary."
                            )
                        },
                        {
                            "inlineData": {
                                "mimeType": clean_mime,
                                "data": audio_base64,
                            }
                        },
                    ],
                }
            ],
            "generationConfig": {"temperature": 0.0, "maxOutputTokens": 2048},
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": "Holocron/0.1.0",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=45) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="replace"))
                candidates = data.get("candidates") or []
                parts = (
                    candidates[0].get("content", {}).get("parts", [])
                    if candidates
                    else []
                )
                text = "".join(str(p.get("text") or "") for p in parts if isinstance(p, dict)).strip()
                return {"ok": True, "text": text, "model": model}
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8", errors="replace")[:300]
            last_error = f"Gemini transcription failed ({err.code}): {raw}"
            if err.code == 404:
                continue
            return {"ok": False, "error": last_error}
        except Exception as exc:
            last_error = f"Gemini transcription error: {str(exc)[:200]}"
            return {"ok": False, "error": last_error}
    return {"ok": False, "error": last_error}


def transcribe_audio(
    *,
    provider: str,
    api_key: str,
    audio_base64: str,
    media_type: str = "audio/webm",
    filename: str = "recording.webm",
    base_url: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Transcribes a base64-encoded audio clip using the selected provider.
    """
    clean_b64 = audio_base64.strip()
    if "," in clean_b64 and clean_b64.startswith("data:"):
        clean_b64 = clean_b64.split(",", 1)[1].strip()
    if not clean_b64:
        return {"ok": False, "error": "Audio data is required."}

    try:
        audio_bytes = base64.b64decode(clean_b64)
    except Exception:
        return {"ok": False, "error": "Invalid audio payload."}

    if not audio_bytes:
        return {"ok": False, "error": "Empty audio recording."}
    if len(audio_bytes) > 15 * 1024 * 1024:
        return {"ok": False, "error": "Audio recording exceeds 15 MB limit."}

    prov = (provider or "").strip().lower()
    if not api_key and prov != "custom":
        return {"ok": False, "error": f"No API key configured for {prov or 'transcription'}."}

    clean_mime = media_type.split(";")[0].strip() or "audio/webm"
    clean_filename = filename.strip() or "recording.webm"

    if prov == "groq":
        return _transcribe_openai_compatible(
            url="https://api.groq.com/openai/v1/audio/transcriptions",
            api_key=api_key,
            model="whisper-large-v3",
            audio_bytes=audio_bytes,
            media_type=clean_mime,
            filename=clean_filename,
        )

    if prov == "openai":
        return _transcribe_openai_compatible(
            url="https://api.openai.com/v1/audio/transcriptions",
            api_key=api_key,
            model="whisper-1",
            audio_bytes=audio_bytes,
            media_type=clean_mime,
            filename=clean_filename,
        )

    if prov == "google":
        return _transcribe_gemini(
            api_key=api_key,
            audio_base64=clean_b64,
            media_type=clean_mime,
        )

    if base_url:
        normalized_base = base_url.rstrip("/")
        if not normalized_base.endswith("/v1") and "/v1/" not in normalized_base:
            normalized_base = f"{normalized_base}/v1"
        return _transcribe_openai_compatible(
            url=f"{normalized_base}/audio/transcriptions",
            api_key=api_key,
            model="whisper-1",
            audio_bytes=audio_bytes,
            media_type=clean_mime,
            filename=clean_filename,
        )

    return {
        "ok": False,
        "error": "Connect a Groq, OpenAI, or Google Gemini key to use voice input.",
    }
