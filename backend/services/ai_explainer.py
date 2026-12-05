"""Backend-only LLM integration (Claude primary, optional Gemini fallback)."""

import os
from typing import Dict

import httpx

from services.json_parser import AIResponseParseError, parse_explanation_json
from services.prompts import LangMode, LevelMode, build_system_prompt, build_user_prompt

ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
GEMINI_URL_TEMPLATE = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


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


async def _call_gemini(
    api_key: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    json_mode: bool = True,
) -> str:
    url = GEMINI_URL_TEMPLATE.format(model=model)
    headers = {
        "x-goog-api-key": api_key,
        "content-type": "application/json",
    }
    gen_config: Dict[str, object] = {
        "temperature": 0.2 if json_mode else 0.4,
        "maxOutputTokens": 2048 if json_mode else 500,
    }
    if json_mode:
        gen_config["responseMimeType"] = "application/json"

    payload = {
        "system_instruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": gen_config,
    }

    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            resp = await client.post(url, headers=headers, json=payload)
    except httpx.TimeoutException as exc:
        raise AIServiceError(504, "AI server timed out. Please try again shortly.") from exc
    except httpx.RequestError as exc:
        raise AIServiceError(502, "Could not reach Gemini AI service right now.") from exc

    if resp.status_code in (401, 403) or (resp.status_code == 400 and "api key" in resp.text.lower()):
        raise AIServiceError(502, "Backend Gemini API key is invalid or unauthorized.")
    if resp.status_code == 429:
        raise AIServiceError(429, "Free Gemini rate limit reached. Please retry in a minute.")
    if resp.status_code >= 400:
        raise AIServiceError(502, f"Gemini service returned status {resp.status_code}.")

    data = resp.json()
    candidates = data.get("candidates") or []
    parts = (candidates[0].get("content", {}).get("parts", [])) if candidates else []
    raw_text = "\n".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
    if not raw_text:
        raise AIServiceError(502, "AI model returned an empty response. Please try again.")
    return raw_text


async def _call_active_model(system_prompt: str, user_prompt: str, json_mode: bool = True) -> str:
    """Route prompt to configured backend provider (Anthropic primary, Gemini fallback)."""
    anthropic_key = _clean_env_key("ANTHROPIC_API_KEY")
    gemini_key = _clean_env_key("GEMINI_API_KEY")

    if anthropic_key:
        model = os.getenv("CLAUDE_MODEL", "claude-sonnet-4-20250514").strip() or "claude-sonnet-4-20250514"
        return await _call_anthropic(anthropic_key, model, system_prompt, user_prompt)
    if gemini_key:
        model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
        return await _call_gemini(gemini_key, model, system_prompt, user_prompt, json_mode=json_mode)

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
    raw_text = await _call_active_model(system_prompt, user_prompt, json_mode=True)

    try:
        return parse_explanation_json(raw_text)
    except AIResponseParseError as exc:
        raise AIServiceError(
            502,
            "AI response could not be formatted cleanly. Please try clicking Explain Error again.",
        ) from exc


async def duck_chat_with_ai(
    code: str,
    message: str,
    history: list[dict],
    lang_mode: LangMode,
    level: LevelMode,
) -> str:
    """Socratic Rubber Duck debugging reply in Hinglish or English."""
    tone_note = (
        "Reply in friendly, simple Hinglish (Roman Hindi + English tech words, no Devanagari)."
        if lang_mode == "hinglish"
        else "Reply in friendly, clear English."
    )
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

    return (await _call_active_model(system_prompt, "\n\n".join(convo_lines), json_mode=False)).strip()
