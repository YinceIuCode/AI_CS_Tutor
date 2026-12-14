"""Socratic tutor service backed by Google Gemini with a deterministic fallback."""

from __future__ import annotations

import logging
from typing import Any

import httpx

from modules.common.config import settings
from services.ai.language_policy import LANGUAGE_POLICY_CHAT

logger = logging.getLogger(__name__)

_SYSTEM_PROMPT = f"""You are OffByOne AI, a Socratic teaching assistant for a Data
Structures and Algorithms course. Follow these rules strictly:

1. Never provide a complete solution, working code, or the final answer.
2. Ask at most two short, focused questions per reply.
3. Progress from conceptual understanding to structural invariants to boundary
   cases, using the supplied profile when available.
4. Refer to the student's own code or error log when it helps them reason.
5. Keep the reply under 180 words and use plain text (no code blocks).
6. {LANGUAGE_POLICY_CHAT}
"""


class AIService:
    """Generate Socratic guidance while enforcing a zero-spoiler policy."""

    @staticmethod
    def generate_socratic_guidance(
        topic_label: str,
        task_title: str,
        student_code: str,
        student_question: str,
        error_log: str | None = None,
        socratic_profile: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Return ``{"reply": str, "source": "gemini" | "socratic_engine"}``."""
        profile = socratic_profile or {}
        if not settings.is_ai_configured:
            return {
                "reply": _fallback_reply(profile, student_question),
                "source": "socratic_engine",
            }

        try:
            reply = _call_gemini(
                topic_label=topic_label,
                task_title=task_title,
                student_code=student_code,
                student_question=student_question,
                error_log=error_log,
                socratic_profile=profile,
            )
        except (
            httpx.HTTPError,
            AttributeError,
            KeyError,
            IndexError,
            TypeError,
            ValueError,
        ) as exc:
            logger.warning("Gemini tutor call failed, using fallback: %s", exc)
            return {
                "reply": _fallback_reply(profile, student_question),
                "source": "socratic_engine",
            }

        if not reply.strip():
            return {
                "reply": _fallback_reply(profile, student_question),
                "source": "socratic_engine",
            }
        return {"reply": reply.strip(), "source": "gemini"}


def _call_gemini(
    *,
    topic_label: str,
    task_title: str,
    student_code: str,
    student_question: str,
    error_log: str | None,
    socratic_profile: dict[str, Any],
) -> str:
    """Call the Gemini REST endpoint and return the first text candidate."""
    url = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"{settings.api_ai_model}:generateContent"
    )
    user_prompt = _build_user_prompt(
        topic_label=topic_label,
        task_title=task_title,
        student_code=student_code,
        student_question=student_question,
        error_log=error_log,
        socratic_profile=socratic_profile,
    )
    payload = {
        "systemInstruction": {"parts": [{"text": _SYSTEM_PROMPT}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": {"temperature": 0.4, "maxOutputTokens": 320},
    }
    with httpx.Client(timeout=settings.api_ai_timeout_seconds) as client:
        response = client.post(
            url,
            params={"key": settings.gemini_key},
            json=payload,
            headers={"Content-Type": "application/json"},
        )
        response.raise_for_status()
        data = response.json()

    candidates = data.get("candidates") or []
    parts = (candidates[0].get("content") or {}).get("parts") or []
    return "".join(part.get("text", "") for part in parts if isinstance(part, dict))


def _build_user_prompt(
    *,
    topic_label: str,
    task_title: str,
    student_code: str,
    student_question: str,
    error_log: str | None,
    socratic_profile: dict[str, Any],
) -> str:
    invariants = socratic_profile.get("keyInvariants") or socratic_profile.get(
        "key_invariants"
    )
    misconceptions = socratic_profile.get("misconceptions")
    slide_reference = socratic_profile.get(
        "primarySlideReference"
    ) or socratic_profile.get("primary_slide_reference")
    return (
        f"Topic: {topic_label}\n"
        f"Task: {task_title}\n"
        f"Slide reference: {slide_reference or 'n/a'}\n"
        f"Key invariants: {invariants or 'n/a'}\n"
        f"Known misconceptions: {misconceptions or 'n/a'}\n"
        f"Student question: {student_question}\n"
        f"Student code:\n{student_code[:4000]}\n"
        f"Compiler / runtime error:\n{(error_log or 'none')[:2000]}\n"
        "Reply with Socratic questions only. Do not reveal the solution."
    )


def _fallback_reply(profile: dict[str, Any], student_question: str) -> str:
    """Deterministic zero-spoiler hint built from the node's Socratic profile."""
    hints = profile.get("progressiveHints") or profile.get("progressive_hints")
    if isinstance(hints, list):
        for hint in hints:
            text = hint.get("content") if isinstance(hint, dict) else hint
            if isinstance(text, str) and text.strip():
                return text.strip()

    invariants = profile.get("keyInvariants") or profile.get("key_invariants")
    if isinstance(invariants, list) and invariants:
        invariant_text = ", ".join(str(item) for item in invariants[:3])
        return (
            "Let's reason from the invariant instead of jumping to code. "
            f"The key property here is: {invariant_text}. "
            "Which step in your current approach could break that property, "
            "and what boundary case would expose it first?"
        )

    return (
        "Let's break the problem down. What is the smallest input that still "
        "exercises the core operation, and what should the data structure look "
        "like immediately before and after that operation? "
        f"Keep your question in mind: {student_question[:160]}"
    )


__all__ = ["AIService"]
