from __future__ import annotations

import re
from typing import Literal

_VIETNAMESE_DIACRITICS_RE = re.compile(
    r"[ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ"
    r"ÀÁẢÃẠẰẮẲẴẶẦẤẨẪẬÈÉẺẼẸỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌỒỐỔỖỘỜỚỞỠỢÙÚỦŨỤỪỨỬỮỰỲÝỶỸỴ]"
)

LANGUAGE_POLICY_CONTENT = (
    "LANGUAGE POLICY:\n"
    "- Strictly generate all output (titles, explanations, questions, options, hints, problem descriptions, and rule summaries) "
    "in the exact same primary language as the provided source material. "
    "If the source slides are in English, output 100% in English; if in Vietnamese, output 100% in Vietnamese. Do not mix languages.\n"
    "- When outputting in Vietnamese, keep standard CS/IT technical terms in English "
    "(e.g. pointer, recursion, linked list, polymorphism, time complexity, heap, stack, CPU, ALU, IEEE 754).\n"
    "- ALWAYS keep code, variable/function names, JSON keys, and technical enum/difficulty values "
    "(Beginner, Intermediate, Advanced, Easy, Medium, Hard) in standard English — never translate them."
)

LANGUAGE_POLICY_CHAT = (
    "LANGUAGE SYNC: Always respond in the same language as the student's latest message "
    "(e.g. Vietnamese question -> Vietnamese reply even if the problem statement is in English; English question -> English reply). "
    "If the latest message is too short or contains only pasted code or compiler errors (language unclear), "
    "fall back to the language of the current lesson/slides (defaulting to English if undetermined). "
    "When replying in Vietnamese, keep standard CS/IT technical terms in English "
    "(e.g. pointer, recursion, linked list, polymorphism, time complexity, heap, stack), "
    "and keep phrasing natural without mixing unrelated foreign words outside English CS/Math terminology."
)


def detect_source_language(text: str | None) -> Literal["English", "Vietnamese"]:
    sample = str(text or "").strip()
    if not sample:
        return "English"
    alpha_count = sum(1 for ch in sample if ch.isalpha())
    if alpha_count == 0:
        return "English"
    vi_count = len(_VIETNAMESE_DIACRITICS_RE.findall(sample))
    if vi_count >= 8 and (vi_count / alpha_count) >= 0.015:
        return "Vietnamese"
    if alpha_count < 80 and vi_count >= 3:
        return "Vietnamese"
    return "English"


def build_content_language_policy(source_language: str) -> str:
    if str(source_language or "").strip().lower().startswith("vi"):
        return (
            f"{LANGUAGE_POLICY_CONTENT}\n"
            "MANDATORY DETECTED SOURCE LANGUAGE: VIETNAMESE. "
            "Write ALL prose (titles, explanations, questions, options, hints, problemStatement, rule_summary) "
            "in natural Vietnamese matching the Vietnamese source slides. Keep code, JSON keys, and standard CS terms in English."
        )
    return (
        f"{LANGUAGE_POLICY_CONTENT}\n"
        "MANDATORY DETECTED SOURCE LANGUAGE: ENGLISH. "
        "Write 100% of ALL output (titles, explanations, questions, options, hints, problemStatement, rule_summary) "
        "strictly in English matching the English source slides. NEVER output Vietnamese or mix languages."
    )


__all__ = [
    "LANGUAGE_POLICY_CHAT",
    "LANGUAGE_POLICY_CONTENT",
    "build_content_language_policy",
    "detect_source_language",
]
