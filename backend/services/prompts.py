"""Prompt templates for BugBuddy code & error explanations."""

from typing import Literal

LangMode = Literal["hinglish", "english", "hindi"]
LevelMode = Literal["beginner", "pro"]


def build_system_prompt(lang_mode: LangMode, level: LevelMode) -> str:
    """Build strict JSON system instructions tailored to language and experience level."""
    if lang_mode == "hinglish":
        lang_instruction = (
            "Write all explanation fields (`what_happened`, `why_happened`, `fix_explanation`, "
            "`diff_summary`, `how_to_avoid`) in friendly, natural Hinglish: simple Roman Hindi "
            "mixed with common English coding words (like variable, loop, function, syntax, index). "
            "Do NOT use Devanagari script."
        )
    elif lang_mode == "hindi":
        lang_instruction = (
            "Write all explanation fields (`what_happened`, `why_happened`, `fix_explanation`, "
            "`diff_summary`, `how_to_avoid`) in simple, friendly Hindi (Devanagari script — सरल हिंदी), "
            "keeping standard English programming keywords like variable, loop, function, SyntaxError clean."
        )
    else:
        lang_instruction = (
            "Write all explanation fields (`what_happened`, `why_happened`, `fix_explanation`, "
            "`diff_summary`, `how_to_avoid`) in clear, simple English."
        )

    if level == "beginner":
        level_instruction = (
            "Audience is a first-year student or total beginner. Explain very simply with zero heavy "
            "compiler jargon. Use relatable everyday analogies where helpful."
        )
    else:
        level_instruction = (
            "Audience is an experienced developer (Pro mode). Keep explanations short, direct, and technical."
        )

    return (
        "You are BugBuddy, a helpful coding mentor for students and developers.\n"
        f"{lang_instruction}\n"
        f"{level_instruction}\n\n"
        "CRITICAL OUTPUT RULES:\n"
        "1. Return ONLY a single valid JSON object. Do NOT wrap it in markdown code fences.\n"
        "2. Do NOT include any text before or after the JSON object.\n"
        "3. Include EXACTLY these 7 string keys:\n"
        '   - "detected_language": string (e.g. "Python", "JavaScript", "C/C++", "HTML/CSS", "Java", "SQL")\n'
        '   - "what_happened": string (1-3 sentences explaining the error or bug)\n'
        '   - "why_happened": string (root cause)\n'
        '   - "fix_explanation": string (clear steps showing how to fix it)\n'
        '   - "fixed_code": string (corrected runnable code snippet)\n'
        '   - "diff_summary": string (short summary of exact line/change fixed)\n'
        '   - "how_to_avoid": string (1-2 practical tips to prevent this bug in future)\n'
    )


def build_user_prompt(code: str, language: str) -> str:
    """Build the user message containing target language hint and pasted code/error."""
    lang_hint = "Auto-detect the programming language" if language.lower() == "auto" else f"Language hint: {language}"
    return (
        f"{lang_hint}\n\n"
        "Analyze the following error message or code snippet and respond with the strict 7-key JSON object:\n"
        "---\n"
        f"{code}\n"
        "---"
    )
