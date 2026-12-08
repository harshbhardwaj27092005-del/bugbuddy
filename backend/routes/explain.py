"""POST /api/explain route with strict validation, rate limiting, and error mapping."""

import os
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from services.ai_explainer import AIServiceError, duck_chat_with_ai, explain_code_with_ai
from services.rate_limiter import IPRateLimiter

MAX_CODE_LENGTH = 10000

router = APIRouter(prefix="/api", tags=["explain"])

rate_limiter = IPRateLimiter(
    max_requests=int(os.getenv("RATE_LIMIT_PER_MINUTE", "20")),
    window_seconds=60,
)


class ExplainRequest(BaseModel):
    """Request schema for POST /api/explain."""

    code: str = Field(..., min_length=1, max_length=MAX_CODE_LENGTH)
    language: str = Field(default="auto", min_length=1, max_length=40)
    lang_mode: Literal["hinglish", "english", "hindi"] = "hinglish"
    level: Literal["beginner", "pro"] = "beginner"

    @field_validator("code")
    @classmethod
    def validate_code_non_empty(cls, value: str) -> str:
        if not value or not value.strip():
            raise ValueError("Please enter or paste an error message or code snippet.")
        if len(value) > MAX_CODE_LENGTH:
            raise ValueError(f"Code input cannot exceed {MAX_CODE_LENGTH} characters.")
        return value

    @field_validator("language")
    @classmethod
    def validate_language(cls, value: str) -> str:
        cleaned = (value or "auto").strip()
        return cleaned if cleaned else "auto"


class ExplainResponse(BaseModel):
    """Strict 7-field response schema returned by BugBuddy."""

    detected_language: str
    what_happened: str
    why_happened: str
    fix_explanation: str
    fixed_code: str
    diff_summary: str
    how_to_avoid: str


class DuckTurn(BaseModel):
    """Single turn in Rubber Duck chat history."""

    role: Literal["user", "duck"]
    text: str = Field(..., min_length=1, max_length=2000)


class DuckRequest(BaseModel):
    """Request schema for POST /api/duck."""

    code: str = Field(default="", max_length=MAX_CODE_LENGTH)
    message: str = Field(..., min_length=1, max_length=1000)
    history: list[DuckTurn] = Field(default_factory=list, max_length=8)
    lang_mode: Literal["hinglish", "english", "hindi"] = "hinglish"
    level: Literal["beginner", "pro"] = "beginner"

    @field_validator("message")
    @classmethod
    def validate_message_non_empty(cls, value: str) -> str:
        if not value or not value.strip():
            raise ValueError("Please type a question for the Rubber Duck.")
        return value.strip()


class DuckResponse(BaseModel):
    """Reply returned by POST /api/duck."""

    reply: str


async def enforce_rate_limit(request: Request) -> None:
    """Enforce per-IP rate limiting (20 requests/minute by default)."""
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        parts = [p.strip() for p in forwarded.split(",") if p.strip()]
        # Rightmost entry is appended by the edge reverse proxy and cannot be spoofed.
        client_ip = parts[-1] if parts else "unknown"
    elif request.client and request.client.host:
        client_ip = request.client.host
    else:
        client_ip = "unknown"

    allowed, retry_after = rate_limiter.check(client_ip)
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail=f"Too many requests. Please wait {retry_after} seconds before trying again.",
            headers={"Retry-After": str(retry_after)},
        )


@router.post("/explain", response_model=ExplainResponse, dependencies=[Depends(enforce_rate_limit)])
async def explain_error(payload: ExplainRequest) -> ExplainResponse:
    """Explain an error or broken code snippet in Hinglish or English."""
    try:
        result = await explain_code_with_ai(
            code=payload.code,
            language=payload.language,
            lang_mode=payload.lang_mode,
            level=payload.level,
        )
        return ExplainResponse(**result)
    except AIServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.post("/duck", response_model=DuckResponse, dependencies=[Depends(enforce_rate_limit)])
async def rubber_duck_chat(payload: DuckRequest) -> DuckResponse:
    """Guided Rubber Duck debugging chat turn."""
    try:
        reply = await duck_chat_with_ai(
            code=payload.code,
            message=payload.message,
            history=[turn.model_dump() for turn in payload.history],
            lang_mode=payload.lang_mode,
            level=payload.level,
        )
        return DuckResponse(reply=reply)
    except AIServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
