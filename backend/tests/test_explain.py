"""Tests for BugBuddy FastAPI validation, JSON parsing, rate limiting, and error handling."""

import json
import sys
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from main import app  # noqa: E402
from routes.explain import rate_limiter  # noqa: E402
from services.ai_explainer import (  # noqa: E402
    DEFAULT_GEMINI_MODEL,
    _RESOLVED_GEMINI_MODEL,
    AIServiceError,
    explain_code_with_ai,
    get_active_provider,
)
from services.json_parser import AIResponseParseError, parse_explanation_json  # noqa: E402
from services.prompts import build_system_prompt  # noqa: E402
from services.rate_limiter import IPRateLimiter  # noqa: E402

SAMPLE_RESPONSE = {
    "detected_language": "Python",
    "what_happened": "Loop ke baad colon missing hai.",
    "why_happened": "Python mein for loop header ke end mein ':' lagana zaroori hota hai.",
    "fix_explanation": "Line 1 ke end mein ':' add karo.",
    "fixed_code": "for i in range(5):\n    print(i)",
    "diff_summary": "Added ':' after range(5)",
    "how_to_avoid": "Hamesha for, if, def line ke end mein ':' check karo.",
}


class SimpleResponse:
    def __init__(self, status_code: int, headers: dict[str, str], body: bytes) -> None:
        self.status_code = status_code
        self.headers = headers
        self.text = body.decode("utf-8", errors="replace")

    def json(self):
        return json.loads(self.text)


def request(method: str, path: str, json_body=None, headers: dict[str, str] | None = None) -> SimpleResponse:
    """Invoke the full FastAPI ASGI stack directly without opening OS sockets."""
    raw_headers = []
    body_bytes = b""
    if json_body is not None:
        body_bytes = json.dumps(json_body).encode("utf-8")
        raw_headers.append((b"content-type", b"application/json"))
        raw_headers.append((b"content-length", str(len(body_bytes)).encode("ascii")))
    if headers:
        for k, v in headers.items():
            raw_headers.append((k.lower().encode("latin-1"), v.encode("latin-1")))

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method.upper(),
        "scheme": "http",
        "path": path,
        "raw_path": path.encode("ascii"),
        "query_string": b"",
        "headers": raw_headers,
        "client": ("127.0.0.1", 12345),
        "server": ("testserver", 80),
    }

    sent_body = False
    status_code = 500
    resp_headers: dict[str, str] = {}
    chunks: list[bytes] = []

    async def receive():
        nonlocal sent_body
        if not sent_body:
            sent_body = True
            return {"type": "http.request", "body": body_bytes, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        nonlocal status_code, resp_headers
        if message["type"] == "http.response.start":
            status_code = message["status"]
            resp_headers = {
                k.decode("latin-1").lower(): v.decode("latin-1")
                for k, v in message.get("headers", [])
            }
        elif message["type"] == "http.response.body":
            chunks.append(message.get("body", b""))

    coro = app(scope, receive, send)
    try:
        while True:
            coro.send(None)
    except StopIteration:
        pass

    return SimpleResponse(status_code=status_code, headers=resp_headers, body=b"".join(chunks))


@pytest.fixture(autouse=True)
def reset_limiter():
    rate_limiter.reset()
    yield
    rate_limiter.reset()


# ---------------------------------------------------------------------------
# JSON Parsing Tests
# ---------------------------------------------------------------------------

def test_parse_plain_json():
    result = parse_explanation_json(json.dumps(SAMPLE_RESPONSE))
    assert result == SAMPLE_RESPONSE


def test_parse_json_with_markdown_fences():
    fenced = f"```json\n{json.dumps(SAMPLE_RESPONSE, indent=2)}\n```"
    result = parse_explanation_json(fenced)
    assert result["detected_language"] == "Python"
    assert result["fixed_code"] == SAMPLE_RESPONSE["fixed_code"]


def test_parse_json_with_surrounding_prose_and_braces_in_code():
    payload = dict(SAMPLE_RESPONSE)
    payload["detected_language"] = "C/C++"
    payload["fixed_code"] = "int main() { return 0; }"
    raw = f"Here is your fix:\n```\n{json.dumps(payload)}\n```\nHope this helps!"
    result = parse_explanation_json(raw)
    assert result["fixed_code"] == "int main() { return 0; }"


def test_parse_json_rejects_malformed_json():
    with pytest.raises(AIResponseParseError):
        parse_explanation_json("{bad json: true")


def test_parse_json_rejects_missing_required_keys():
    incomplete = {"detected_language": "Python", "what_happened": "Oops"}
    with pytest.raises(AIResponseParseError) as exc_info:
        parse_explanation_json(json.dumps(incomplete))
    assert "missing required field" in str(exc_info.value).lower()


def test_parse_json_rejects_empty_text():
    with pytest.raises(AIResponseParseError):
        parse_explanation_json("   ")


# ---------------------------------------------------------------------------
# Prompt, Health & CORS Tests
# ---------------------------------------------------------------------------

def test_prompts_reflect_hinglish_and_pro_modes():
    hinglish_beginner = build_system_prompt("hinglish", "beginner")
    english_pro = build_system_prompt("english", "pro")
    hindi_beginner = build_system_prompt("hindi", "beginner")
    assert "Roman Hindi" in hinglish_beginner
    assert "Devanagari" in hindi_beginner
    assert "beginner" in hinglish_beginner.lower()
    assert "short, direct, and technical" in english_pro


def test_health_endpoint_does_not_leak_keys(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-secret-test-value-12345")
    resp = request("GET", "/api/health")
    assert resp.status_code == 200
    assert resp.headers.get("x-content-type-options") == "nosniff"
    assert resp.headers.get("x-frame-options") == "DENY"
    body = resp.json()
    assert body["status"] == "ok"
    assert body["provider"] == "anthropic"
    assert "sk-ant-secret" not in resp.text


def test_cors_headers_for_configured_origin():
    resp = request(
        "OPTIONS",
        "/api/explain",
        headers={
            "Origin": "http://localhost:5500",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "http://localhost:5500"


# ---------------------------------------------------------------------------
# Input Validation & API Endpoint Tests
# ---------------------------------------------------------------------------

def test_explain_rejects_empty_and_whitespace_code():
    for bad_code in ("", "   \n\t  "):
        resp = request(
            "POST",
            "/api/explain",
            json_body={"code": bad_code, "language": "auto", "lang_mode": "hinglish", "level": "beginner"},
        )
        assert resp.status_code == 422
        assert "error" in resp.json()


def test_explain_rejects_over_10000_chars():
    resp = request(
        "POST",
        "/api/explain",
        json_body={"code": "x" * 10001, "language": "python", "lang_mode": "english", "level": "pro"},
    )
    assert resp.status_code == 422
    assert "error" in resp.json()


def test_explain_rejects_invalid_mode_or_level():
    resp = request(
        "POST",
        "/api/explain",
        json_body={"code": "print(1)", "language": "python", "lang_mode": "french", "level": "beginner"},
    )
    assert resp.status_code == 422


def test_explain_allows_10000_chars_and_returns_7_fields():
    with patch("routes.explain.explain_code_with_ai", new=AsyncMock(return_value=SAMPLE_RESPONSE)):
        resp = request(
            "POST",
            "/api/explain",
            json_body={"code": "a" * 10000, "language": "auto", "lang_mode": "hinglish", "level": "beginner"},
        )
    assert resp.status_code == 200
    data = resp.json()
    assert set(data.keys()) == set(SAMPLE_RESPONSE.keys())


def test_explain_handles_ai_failure_with_friendly_message(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    with patch(
        "routes.explain.explain_code_with_ai",
        new=AsyncMock(side_effect=AIServiceError(504, "AI server took too long to respond.")),
    ):
        resp = request(
            "POST",
            "/api/explain",
            json_body={"code": "print(x)", "language": "python", "lang_mode": "english", "level": "beginner"},
        )
    assert resp.status_code == 504
    assert "took too long" in resp.json()["error"]


# ---------------------------------------------------------------------------
# Rate Limiter Tests
# ---------------------------------------------------------------------------

def test_rate_limiter_unit_window():
    limiter = IPRateLimiter(max_requests=2, window_seconds=60)
    assert limiter.check("1.2.3.4", now=100.0)[0] is True
    assert limiter.check("1.2.3.4", now=101.0)[0] is True
    allowed, retry_after = limiter.check("1.2.3.4", now=102.0)
    assert allowed is False
    assert retry_after >= 58
    assert limiter.check("5.6.7.8", now=102.0)[0] is True
    assert limiter.check("1.2.3.4", now=161.0)[0] is True


def test_explain_rate_limit_21st_request_returns_429():
    with patch("routes.explain.explain_code_with_ai", new=AsyncMock(return_value=SAMPLE_RESPONSE)):
        for idx in range(20):
            resp = request(
                "POST",
                "/api/explain",
                headers={"X-Forwarded-For": "10.0.0.99"},
                json_body={"code": f"print({idx})", "language": "python", "lang_mode": "english", "level": "pro"},
            )
            assert resp.status_code == 200

        blocked = request(
            "POST",
            "/api/explain",
            headers={"X-Forwarded-For": "10.0.0.99"},
            json_body={"code": "print(21)", "language": "python", "lang_mode": "english", "level": "pro"},
        )
        assert blocked.status_code == 429
        assert "retry-after" in blocked.headers
        assert "Too many requests" in blocked.json()["error"]


# ---------------------------------------------------------------------------
# Gemini Fallback Integration Tests (Mocked HTTP)
# ---------------------------------------------------------------------------

def _run_coro_sync(coro):
    try:
        while True:
            coro.send(None)
    except StopIteration as stop:
        return stop.value


def test_gemini_fallback_selected_and_succeeds(monkeypatch):
    _RESOLVED_GEMINI_MODEL.clear()
    monkeypatch.setenv("ANTHROPIC_API_KEY", "")
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaFakeGeminiTestKey999")
    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    assert get_active_provider() == "gemini"

    captured = {}

    class FakeResp:
        status_code = 200
        text = "{}"

        def json(self):
            return {
                "candidates": [
                    {"content": {"parts": [{"text": f"```json\n{json.dumps(SAMPLE_RESPONSE)}\n```"}]}}
                ]
            }

    class FakeClient:
        def __init__(self, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def post(self, url, headers=None, json=None):
            captured["url"] = url
            captured["headers"] = headers or {}
            captured["json"] = json or {}
            return FakeResp()

    with patch("services.ai_explainer.httpx.AsyncClient", FakeClient):
        result = _run_coro_sync(explain_code_with_ai("for i in range(5)", "python", "hinglish", "beginner"))

    _RESOLVED_GEMINI_MODEL.clear()
    assert result == SAMPLE_RESPONSE
    assert DEFAULT_GEMINI_MODEL in captured["url"]
    assert captured["headers"].get("x-goog-api-key") == "AIzaFakeGeminiTestKey999"
    assert captured["json"]["generationConfig"]["responseMimeType"] == "application/json"


def test_gemini_404_auto_discovers_and_caches_working_model(monkeypatch):
    _RESOLVED_GEMINI_MODEL.clear()
    monkeypatch.setenv("ANTHROPIC_API_KEY", "")
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaAutoDiscoverKey123")
    monkeypatch.delenv("GEMINI_MODEL", raising=False)

    posted_urls = []

    class FakeResp:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload
            self.text = json.dumps(payload)

        def json(self):
            return self._payload

    class FakeClient:
        def __init__(self, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def get(self, _url, headers=None):
            return FakeResp(
                200,
                {
                    "models": [
                        {"name": "models/gemini-2.5-flash-tts", "supportedGenerationMethods": ["generateContent"]},
                        {"name": "models/gemini-3.8-flash", "supportedGenerationMethods": ["generateContent"]},
                        {"name": "models/embedding-001", "supportedGenerationMethods": ["embedContent"]},
                    ]
                },
            )

        async def post(self, url, headers=None, json=None):
            posted_urls.append(url)
            if "gemini-3.8-flash" in url:
                return FakeResp(
                    200,
                    {"candidates": [{"content": {"parts": [{"text": json_module_dumps(SAMPLE_RESPONSE)}]}}]},
                )
            return FakeResp(404, {"error": {"message": "Model not found"}})

    json_module_dumps = json.dumps
    with patch("services.ai_explainer.httpx.AsyncClient", FakeClient):
        first = _run_coro_sync(explain_code_with_ai("for i in range(5)", "python", "hinglish", "beginner"))
        second = _run_coro_sync(explain_code_with_ai("for i in range(5)", "python", "hinglish", "beginner"))

    _RESOLVED_GEMINI_MODEL.clear()
    assert first == SAMPLE_RESPONSE
    assert second == SAMPLE_RESPONSE
    assert DEFAULT_GEMINI_MODEL in posted_urls[0]
    assert "gemini-3.8-flash" in posted_urls[1]
    assert len(posted_urls) == 3 and "gemini-3.8-flash" in posted_urls[2]


def test_gemini_invalid_key_400_returns_friendly_error(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaBadKey")

    class FakeBadResp:
        status_code = 400
        text = '{"error": {"message": "API key not valid. Please pass a valid API key."}}'

    class FakeClient:
        def __init__(self, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def post(self, *_args, **_kwargs):
            return FakeBadResp()

    with patch("services.ai_explainer.httpx.AsyncClient", FakeClient):
        with pytest.raises(AIServiceError) as exc_info:
            _run_coro_sync(explain_code_with_ai("print(1)", "python", "english", "beginner"))

    assert exc_info.value.status_code == 502
    assert "GEMINI_API_KEY" not in exc_info.value.message or "invalid" in exc_info.value.message.lower()
    assert "AIzaBadKey" not in exc_info.value.message


def test_gemini_503_and_timeout_recover_via_fallback(monkeypatch):
    _RESOLVED_GEMINI_MODEL.clear()
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaRecoverTestKey777")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.5-flash")
    seen_urls = []

    class FakeResp:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload
            self.text = json.dumps(payload)

        def json(self):
            return self._payload

    class FakeClient:
        def __init__(self, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def post(self, url, headers=None, json=None):
            seen_urls.append(url)
            if "gemini-3.5-flash:" in url:
                return FakeResp(503, {"error": {"message": "Overloaded"}})
            return FakeResp(
                200,
                {"candidates": [{"content": {"parts": [{"text": json_module_dumps(SAMPLE_RESPONSE)}]}}]},
            )

    json_module_dumps = json.dumps
    with patch("services.ai_explainer.httpx.AsyncClient", FakeClient):
        res = _run_coro_sync(explain_code_with_ai("print(x)", "python", "hinglish", "beginner"))

    _RESOLVED_GEMINI_MODEL.clear()
    assert res == SAMPLE_RESPONSE
    assert len(seen_urls) == 2 and "gemini-3.5-flash-lite" in seen_urls[1]


def test_rate_limiter_uses_rightmost_xff_ip():
    rate_limiter.reset()
    for idx in range(20):
        resp = asyncio_or_sync_post_with_xff(f"10.0.0.{idx}, 198.51.100.7")
        assert resp.status_code == 200 or resp.status_code == 503
    blocked = asyncio_or_sync_post_with_xff("10.0.0.99, 198.51.100.7")
    assert blocked.status_code == 429
    rate_limiter.reset()


def asyncio_or_sync_post_with_xff(xff_val: str):
    return request("POST", "/api/explain", json_body={"code": "print(1)", "language": "python"}, headers={"X-Forwarded-For": xff_val})


def test_unconfigured_keys_return_friendly_503(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "your_anthropic_api_key_here")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    assert get_active_provider() == "unconfigured"
    with pytest.raises(AIServiceError) as exc_info:
        _run_coro_sync(explain_code_with_ai("print(1)", "python", "hinglish", "beginner"))
    assert exc_info.value.status_code == 503


def test_duck_endpoint_returns_reply_and_validates_message():
    bad = request(
        "POST",
        "/api/duck",
        json_body={"code": "print(1)", "message": "   ", "lang_mode": "hinglish", "level": "beginner"},
    )
    assert bad.status_code == 422

    with patch("routes.explain.duck_chat_with_ai", new=AsyncMock(return_value="Loop mein i++ check kiya?")):
        ok = request(
            "POST",
            "/api/duck",
            json_body={
                "code": "for(let i=0;i<5;){}",
                "message": "Mera loop kyun ruk nahi raha?",
                "history": [{"role": "user", "text": "Help"}],
                "lang_mode": "hinglish",
                "level": "beginner",
            },
        )
    assert ok.status_code == 200
    assert ok.json()["reply"] == "Loop mein i++ check kiya?"
