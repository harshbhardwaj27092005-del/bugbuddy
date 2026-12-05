"""Safe JSON extraction and schema validation for LLM responses."""

import json
import re
from typing import Any, Dict

REQUIRED_KEYS = (
    "detected_language",
    "what_happened",
    "why_happened",
    "fix_explanation",
    "fixed_code",
    "diff_summary",
    "how_to_avoid",
)


class AIResponseParseError(ValueError):
    """Raised when the AI output cannot be parsed into the required 7-key JSON schema."""


def strip_code_fences(raw_text: str) -> str:
    """Remove leading/trailing markdown code fences such as ```json ... ```."""
    cleaned = raw_text.strip()
    fence_match = re.match(r"^```(?:json|JSON)?\s*\n?(.*?)\n?\s*```$", cleaned, flags=re.DOTALL)
    if fence_match:
        return fence_match.group(1).strip()
    return cleaned


def extract_json_object_text(text: str) -> str:
    """Locate the first balanced JSON object inside raw text if surrounding prose exists."""
    stripped = strip_code_fences(text)
    if stripped.startswith("{") and stripped.endswith("}"):
        return stripped

    start = stripped.find("{")
    if start == -1:
        raise AIResponseParseError("Model response did not contain a JSON object.")

    depth = 0
    in_string = False
    escape = False
    for idx in range(start, len(stripped)):
        ch = stripped[idx]
        if escape:
            escape = False
            continue
        if ch == "\\" and in_string:
            escape = True
            continue
        if ch == '"':
            in_string = not in_string
            continue
        if in_string:
            continue
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return stripped[start : idx + 1]

    raise AIResponseParseError("Model response contained an incomplete JSON object.")


def parse_explanation_json(raw_text: str) -> Dict[str, str]:
    """Parse raw model text safely, strip fences, and validate all 7 expected fields."""
    if not isinstance(raw_text, str) or not raw_text.strip():
        raise AIResponseParseError("Received an empty response from the AI model.")

    candidate = extract_json_object_text(raw_text)
    try:
        parsed: Any = json.loads(candidate)
    except json.JSONDecodeError as exc:
        raise AIResponseParseError(f"Could not parse JSON from AI response: {exc.msg}") from exc

    if not isinstance(parsed, dict):
        raise AIResponseParseError("AI response JSON must be an object.")

    normalized: Dict[str, str] = {}
    missing = []
    for key in REQUIRED_KEYS:
        if key not in parsed or parsed[key] is None:
            missing.append(key)
            continue
        val = parsed[key]
        if isinstance(val, (list, tuple)):
            normalized[key] = "\n".join(str(item) for item in val).strip()
        else:
            normalized[key] = str(val).strip()

    if missing:
        raise AIResponseParseError(f"AI response JSON is missing required field(s): {', '.join(missing)}")

    if not normalized["what_happened"] or not normalized["fix_explanation"]:
        raise AIResponseParseError("AI response returned blank explanation fields.")

    return normalized
