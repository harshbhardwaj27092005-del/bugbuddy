"""Backend-only LLM integration (Claude primary, optional Gemini fallback)."""

import os
import re
from typing import Dict, List

import httpx

from services.json_parser import AIResponseParseError, parse_explanation_json
from services.prompts import LangMode, LevelMode, build_system_prompt, build_user_prompt

ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
GEMINI_MODELS_URL = "https://generativelanguage.googleapis.com/v1beta/models"
GEMINI_URL_TEMPLATE = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
GEMINI_FALLBACK_MODELS = (
    "gemini-3.5-flash-lite",
    "gemini-flash-latest",
    "gemini-2.5-flash-lite",
    "gemini-3-flash-preview",
    "gemini-2.0-flash",
)
_EXCLUDED_GEMINI_TOKENS = (
    "tts",
    "imagen",
    "veo",
    "embedding",
    "aqa",
    "audio",
    "live",
    "robotics",
    "computer-use",
    "customtools",
)
# Cache discovered working model per (key-prefix, configured-model) across warm requests.
_RESOLVED_GEMINI_MODEL: Dict[str, str] = {}


class AIServiceError(Exception):
    """Structured friendly error raised when upstream AI calls fail."""

    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message


def _clean_env_key(name: str) -> str:
    val = os.getenv(name, "").strip()
    if not val or val.startswith("your_"):
        return ""
    return val


def get_active_provider() -> str:
    """Report active provider name without revealing any secrets."""
    if _clean_env_key("ANTHROPIC_API_KEY"):
        return "anthropic"
    if _clean_env_key("GEMINI_API_KEY"):
        return "gemini"
    return "unconfigured"


async def _call_anthropic(
    api_key: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
) -> str:
    headers = {
        "x-api-key": api_key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    }
    payload = {
        "model": model,
        "max_tokens": 1200,
        "temperature": 0.2,
        "system": system_prompt,
        "messages": [{"role": "user", "content": user_prompt}],
    }

    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            resp = await client.post(ANTHROPIC_URL, headers=headers, json=payload)
    except httpx.TimeoutException as exc:
        raise AIServiceError(
            504,
            "AI server took too long to respond. Please try again in a few seconds.",
        ) from exc
    except httpx.RequestError as exc:
        raise AIServiceError(
            502,
            "Could not reach the AI service right now. Please check your internet connection.",
        ) from exc

    if resp.status_code in (401, 403):
        raise AIServiceError(
            502,
            "Backend API authentication failed. Please check ANTHROPIC_API_KEY in backend/.env.",
        )
    if resp.status_code == 429:
        raise AIServiceError(
            429,
            "AI service is temporarily busy (rate limit hit). Please wait a moment and try again.",
        )
    if resp.status_code >= 400:
        raise AIServiceError(
            502,
            f"AI service returned an unexpected status ({resp.status_code}). Please try again shortly.",
        )

    data = resp.json()
    blocks = data.get("content") or []
    text_parts = [b.get("text", "") for b in blocks if isinstance(b, dict) and b.get("type") == "text"]
    raw_text = "\n".join(text_parts).strip()
    if not raw_text:
        raise AIServiceError(502, "AI service returned an empty message. Please try again.")
    return raw_text


def _is_usable_text_gemini_model(model_id: str) -> bool:
    """Return True if a Gemini model ID looks like a general text/JSON Flash or Pro model."""
    low = model_id.lower()
    return "gemini" in low and not any(tok in low for tok in _EXCLUDED_GEMINI_TOKENS)


def _gemini_model_priority(model_id: str) -> tuple:
    """Sort key preferring fast stable Flash-Lite / Flash-Latest models over slower preview/Pro variants."""
    low = model_id.lower()
    ver_match = re.search(r"(\d+(?:\.\d+)?)", low)
    ver = float(ver_match.group(1)) if ver_match else 0.0
    stable = 0 if ("preview" in low or "exp" in low) else 1
    fast_tier = 3 if "flash-lite" in low else (2 if "flash-latest" in low else (1 if "flash" in low else 0))
    return (stable, fast_tier, ver)


async def _discover_gemini_models(client: httpx.AsyncClient, api_key: str) -> List[str]:
    """Query Gemini models.list to find active generateContent models for this API key."""
    getter = getattr(client, "get", None)
    if getter is None:
        return []
    try:
        resp = await getter(GEMINI_MODELS_URL, headers={"x-goog-api-key": api_key})
    except httpx.RequestError:
        return []
    if getattr(resp, "status_code", 0) != 200:
        return []

    raw_models = (resp.json() or {}).get("models") or []
    usable: List[str] = []
    for entry in raw_models:
        if not isinstance(entry, dict):
            continue
        methods = entry.get("supportedGenerationMethods") or []
        if "generateContent" not in methods:
            continue
        name = str(entry.get("name", "")).removeprefix("models/").strip()
        if name and _is_usable_text_gemini_model(name):
            usable.append(name)

    usable.sort(key=_gemini_model_priority, reverse=True)
    return usable


async def _call_gemini(
    api_key: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    json_mode: bool = True,
    exclude_models: set[str] | None = None,
) -> tuple[str, str]:
    headers = {
        "x-goog-api-key": api_key,
        "content-type": "application/json",
    }
    gen_config: Dict[str, object] = {
        "temperature": 0.2 if json_mode else 0.4,
        "maxOutputTokens": 4096 if json_mode else 2048,
    }
    if json_mode:
        gen_config["responseMimeType"] = "application/json"

    payload = {
        "system_instruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": gen_config,
    }

    cache_key = f"{api_key[:8]}:{model}"
    skip = set(exclude_models or ())
    active_model = _RESOLVED_GEMINI_MODEL.get(cache_key, model)
    if active_model in skip:
        active_model = next((m for m in GEMINI_FALLBACK_MODELS if m not in skip), active_model)

    last_resp = None
    last_exc: Exception | None = None
    used_model = active_model

    async with httpx.AsyncClient(timeout=18.0) as client:
        discovered: List[str] = []
        tried: list[str] = []

        async def try_model(target_model: str):
            nonlocal last_resp, last_exc, used_model
            used_model = target_model
            tried.append(target_model)
            try:
                resp = await client.post(
                    GEMINI_URL_TEMPLATE.format(model=target_model),
                    headers=headers,
                    json=payload,
                )
                last_resp = resp
                last_exc = None
                return resp
            except httpx.TimeoutException as exc:
                last_exc = exc
                return None
            except httpx.RequestError as exc:
                raise AIServiceError(502, "Could not reach Gemini AI service right now.") from exc

        resp = await try_model(active_model)
        should_fallback = (resp is None) or (resp.status_code in (404, 429, 503))
        if should_fallback:
            _RESOLVED_GEMINI_MODEL.pop(cache_key, None)
            if resp is not None and resp.status_code == 404:
                discovered = await _discover_gemini_models(client, api_key)
            candidates = list(dict.fromkeys([*discovered, *GEMINI_FALLBACK_MODELS]))
            for candidate in [c for c in candidates if c not in tried and c not in skip][:5]:
                resp = await try_model(candidate)
                if resp is not None and resp.status_code < 400:
                    _RESOLVED_GEMINI_MODEL[cache_key] = candidate
                    break
                if resp is not None and resp.status_code not in (404, 429, 503):
                    break

    if last_resp is None and isinstance(last_exc, httpx.TimeoutException):
        raise AIServiceError(504, "AI server timed out. Please try again shortly.") from last_exc

    resp = last_resp
    assert resp is not None
    if resp.status_code in (401, 403) or (resp.status_code == 400 and "api key" in resp.text.lower()):
        raise AIServiceError(502, "Backend Gemini API key is invalid or unauthorized.")
    if resp.status_code == 429:
        raise AIServiceError(429, "Free Gemini rate limit reached. Please retry in a minute.")
    if resp.status_code >= 400:
        raise AIServiceError(502, f"Gemini service returned status {resp.status_code}.")

    if used_model == active_model and cache_key not in _RESOLVED_GEMINI_MODEL:
        _RESOLVED_GEMINI_MODEL[cache_key] = used_model

    data = resp.json()
    candidates = data.get("candidates") or []
    parts = (candidates[0].get("content", {}).get("parts", [])) if candidates else []
    raw_text = "\n".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
    if not raw_text:
        raise AIServiceError(502, "AI model returned an empty response. Please try again.")
    return raw_text, used_model


async def _call_active_model(
    system_prompt: str,
    user_prompt: str,
    json_mode: bool = True,
    exclude_models: set[str] | None = None,
) -> tuple[str, str]:
    """Route prompt to configured backend provider (Anthropic primary, Gemini fallback)."""
    anthropic_key = _clean_env_key("ANTHROPIC_API_KEY")
    gemini_key = _clean_env_key("GEMINI_API_KEY")

    if anthropic_key:
        model = os.getenv("CLAUDE_MODEL", "claude-sonnet-4-20250514").strip() or "claude-sonnet-4-20250514"
        return await _call_anthropic(anthropic_key, model, system_prompt, user_prompt), model
    if gemini_key:
        model = os.getenv("GEMINI_MODEL", DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL
        return await _call_gemini(
            gemini_key,
            model,
            system_prompt,
            user_prompt,
            json_mode=json_mode,
            exclude_models=exclude_models,
        )

    raise AIServiceError(
        503,
        "Backend AI key is not configured yet. Add ANTHROPIC_API_KEY (or GEMINI_API_KEY) to backend/.env.",
    )


async def explain_code_with_ai(
    code: str,
    language: str,
    lang_mode: LangMode,
    level: LevelMode,
) -> Dict[str, str]:
    """Generate and strictly parse a BugBuddy explanation using backend-only API credentials."""
    system_prompt = build_system_prompt(lang_mode=lang_mode, level=level)
    user_prompt = build_user_prompt(code=code, language=language)
    raw_text, used_model = await _call_active_model(system_prompt, user_prompt, json_mode=True)

    try:
        return parse_explanation_json(raw_text)
    except AIResponseParseError as first_exc:
        # Retry once on another fast fallback model if primary returned truncated/malformed JSON.
        gemini_key = _clean_env_key("GEMINI_API_KEY")
        if gemini_key and not _clean_env_key("ANTHROPIC_API_KEY"):
            cfg_model = os.getenv("GEMINI_MODEL", DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL
            _RESOLVED_GEMINI_MODEL.pop(f"{gemini_key[:8]}:{cfg_model}", None)
            retry_text, _ = await _call_active_model(
                system_prompt,
                user_prompt,
                json_mode=True,
                exclude_models={used_model},
            )
            try:
                return parse_explanation_json(retry_text)
            except AIResponseParseError:
                pass
        raise AIServiceError(
            502,
            "AI response could not be formatted cleanly. Please try clicking Explain Error again.",
        ) from first_exc


async def duck_chat_with_ai(
    code: str,
    message: str,
    history: list[dict],
    lang_mode: LangMode,
    level: LevelMode,
) -> str:
    """Socratic Rubber Duck debugging reply in Hinglish, Hindi, or English."""
    if lang_mode == "hinglish":
        tone_note = "Reply in friendly, simple Hinglish (Roman Hindi + English tech words, no Devanagari)."
    elif lang_mode == "hindi":
        tone_note = "Reply in friendly, simple Hindi (Devanagari script) keeping standard coding keywords in English."
    else:
        tone_note = "Reply in friendly, clear English."
    depth_note = (
        "Keep it beginner-friendly with no heavy jargon."
        if level == "beginner"
        else "Keep it crisp and technical."
    )
    system_prompt = (
        "You are BugBuddy's Rubber Duck Debugging mentor. Help the student discover the bug themselves "
        "in 2 to 4 short sentences, optionally ending with one focused guiding question.\n"
        f"{tone_note} {depth_note} Return plain text only (no markdown headings)."
    )

    convo_lines = [f"Student's code/error:\n{code or '(none provided)'}"]
    for turn in history[-6:]:
        role_label = "Duck" if turn.get("role") == "duck" else "Student"
        convo_lines.append(f"{role_label}: {turn.get('text', '')}")
    convo_lines.append(f"Student: {message}")

    reply_text, _ = await _call_active_model(system_prompt, "\n\n".join(convo_lines), json_mode=False)
    return reply_text.strip()
