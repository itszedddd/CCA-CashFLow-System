import hashlib
import json
import os
import re
import threading
import time
import urllib.request

URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
GENERATE_CONTENT_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
CHAT_MODELS = [
    m for m in dict.fromkeys([
        os.getenv("GEMINI_CHAT_MODEL", "").strip(),
        MODEL,
        "gemini-2.5-flash",
    ]) if m
]
CACHE_TTL = 3600
_cache = {}
_lock = threading.Lock()


def enabled():
    return bool(os.getenv("GEMINI_API_KEY", "").strip())


def fingerprint(data):
    raw = json.dumps(data, sort_keys=True, default=str, ensure_ascii=False)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _cache_get(key):
    with _lock:
        item = _cache.get(key)
    if not item:
        return None
    value, created = item
    if time.monotonic() - created > CACHE_TTL:
        with _lock:
            _cache.pop(key, None)
        return None
    return value


def _cache_set(key, value):
    with _lock:
        _cache[key] = (value, time.monotonic())


def _extract_text(payload):
    direct = payload.get("output_text")
    if isinstance(direct, str) and direct.strip():
        return direct.strip()
    chunks = []
    for step in payload.get("steps", []) or []:
        for item in step.get("content", []) or []:
            text = item.get("text")
            if isinstance(text, str) and text.strip():
                chunks.append(text.strip())
    return "\n".join(chunks).strip()


def _strip_fences(text):
    cleaned = str(text or "").strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip()


def generate_json(cache_key, system_instruction, prompt, schema, max_output_tokens=4000):
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None

    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    body = {
        "model": MODEL,
        "input": prompt,
        "store": False,
        "system_instruction": system_instruction,
        "generation_config": {
            "max_output_tokens": max_output_tokens,
            "thinking_level": "minimal",
        },
        "response_format": {
            "type": "text",
            "mime_type": "application/json",
            "schema": schema,
        },
    }
    request = urllib.request.Request(
        URL,
        data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
            "Api-Revision": "2026-05-20",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(request, timeout=14) as response:
            payload = json.loads(response.read().decode("utf-8"))
        text = _extract_text(payload)
        if not text:
            raise ValueError("empty response")
        result = json.loads(_strip_fences(text))
        if not isinstance(result, dict):
            return None
        _cache_set(cache_key, result)
        return result
    except Exception as exc:
        detail = str(exc)[:300]
        print(f"[gemini] using fallback: {type(exc).__name__}: {detail}")
        return None


def _extract_generate_content_text(payload):
    for cand in payload.get("candidates", []) or []:
        parts = ((cand.get("content") or {}).get("parts")) or []
        chunks = [p.get("text", "").strip() for p in parts if isinstance(p.get("text"), str) and p.get("text").strip()]
        if chunks:
            return "\n".join(chunks).strip()
    return ""


def generate_chat_reply(cache_key, system_instruction, history, message, max_output_tokens=600):
    """Multi-turn conversational Gemini reply using interactions API first, then generateContent."""
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None

    cached = _cache_get(cache_key)
    if isinstance(cached, str) and cached.strip():
        return cached

    transcript_lines = []
    contents = []
    for turn in (history or [])[-8:]:
        if not isinstance(turn, dict):
            continue
        text = str(turn.get("text") or turn.get("content") or "").strip()
        if not text:
            continue
        raw_role = str(turn.get("role") or "user").strip().lower()
        is_bot = raw_role in ("assistant", "model", "bot", "ai")
        transcript_lines.append(f"{'Assistant' if is_bot else 'Parent/Student'}: {text[:800]}")
        role = "model" if is_bot else "user"
        if contents and contents[-1]["role"] == role:
            contents[-1]["parts"].append({"text": text[:800]})
        else:
            contents.append({"role": role, "parts": [{"text": text[:800]}]})

    clean_message = str(message or "").strip()[:600]
    if clean_message:
        transcript_lines.append(f"Parent/Student (current message): {clean_message}")
        if contents and contents[-1]["role"] == "user":
            contents[-1]["parts"].append({"text": clean_message})
        else:
            contents.append({"role": "user", "parts": [{"text": clean_message}]})
    elif not contents:
        return None

    # Primary: proven /v1beta/interactions endpoint with configured MODEL
    interaction_prompt = (
        "Conversation transcript:\n"
        + "\n".join(transcript_lines)
        + "\n\nRespond directly to the current Parent/Student message. Return JSON {\"reply\": string}."
    )
    interaction_res = generate_json(
        cache_key=cache_key + ":ix",
        system_instruction=system_instruction,
        prompt=interaction_prompt,
        schema={
            "type": "object",
            "properties": {"reply": {"type": "string"}},
            "required": ["reply"],
        },
        max_output_tokens=max_output_tokens,
    )
    if interaction_res and str(interaction_res.get("reply") or "").strip():
        text = str(interaction_res["reply"]).strip()
        _cache_set(cache_key, text)
        return text

    # Secondary: generateContent REST API
    body = {
        "systemInstruction": {"parts": [{"text": str(system_instruction or "")}]},
        "contents": contents,
        "generationConfig": {
            "maxOutputTokens": max_output_tokens,
            "temperature": 0.45,
        },
    }
    raw_body = json.dumps(body, ensure_ascii=False).encode("utf-8")

    for model_name in CHAT_MODELS:
        request = urllib.request.Request(
            GENERATE_CONTENT_URL.format(model=model_name),
            data=raw_body,
            headers={
                "Content-Type": "application/json",
                "x-goog-api-key": api_key,
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                payload = json.loads(response.read().decode("utf-8"))
            text = _strip_fences(_extract_generate_content_text(payload))
            if text:
                _cache_set(cache_key, text)
                return text
        except Exception as exc:
            detail = str(exc)[:220]
            print(f"[gemini-chat] {model_name} fallback: {type(exc).__name__}: {detail}")

    return None
