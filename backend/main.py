"""BugBuddy FastAPI Backend Entry Point."""

import os
import sys
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

# Ensure backend directory is importable whether started from `backend/` or repo root.
BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

load_dotenv(BACKEND_DIR / ".env")

from routes.explain import rate_limiter, router as explain_router  # noqa: E402
from services.ai_explainer import get_active_provider  # noqa: E402


def parse_cors_origins() -> list[str]:
    raw = os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5500,http://127.0.0.1:5500,http://localhost:3000",
    )
    origins = [origin.strip() for origin in raw.split(",") if origin.strip()]
    return origins or ["http://localhost:5500", "http://127.0.0.1:5500"]


app = FastAPI(
    title="BugBuddy API",
    description="Backend proxy for BugBuddy Hinglish/English error & code explanations.",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=parse_cors_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)


class SecurityHeadersMiddleware:
    """Pure ASGI middleware to attach HTTP security headers without BaseHTTPMiddleware overhead."""

    def __init__(self, asgi_app) -> None:
        self.asgi_app = asgi_app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.asgi_app(scope, receive, send)
            return

        async def send_with_headers(message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                headers.extend(
                    [
                        (b"x-content-type-options", b"nosniff"),
                        (b"x-frame-options", b"DENY"),
                        (b"referrer-policy", b"no-referrer"),
                    ]
                )
                message = {**message, "headers": headers}
            await send(message)

        await self.asgi_app(scope, receive, send_with_headers)


app.add_middleware(SecurityHeadersMiddleware)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
    """Return clean, beginner-friendly validation error payloads."""
    first = exc.errors()[0] if exc.errors() else {}
    msg = first.get("msg", "Invalid request input.")
    if msg.startswith("Value error, "):
        msg = msg[len("Value error, ") :]
    return JSONResponse(status_code=422, content={"error": msg, "detail": msg})


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    """Ensure all HTTP errors follow the consistent { error, detail } shape."""
    detail = str(exc.detail)
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": detail, "detail": detail},
        headers=exc.headers,
    )


@app.get("/api/health", tags=["health"])
async def health_check() -> dict:
    """Health check endpoint (never leaks secrets)."""
    return {
        "status": "ok",
        "service": "BugBuddy API",
        "provider": get_active_provider(),
        "rate_limit_per_minute": rate_limiter.max_requests,
    }


app.include_router(explain_router)
