from __future__ import annotations

from modules.lecture.roadmap import _sanitize_task_content
from services.rag.roadmap_pipeline import normalize_theory_markdown


def test_normalize_theory_markdown_unescapes_single_and_multi_layer_newlines():
    raw = "## Recursion\\n\\nRecursion solves a problem via subproblems.\\\\n\\\\n### Base Case\\r\\nAlways define a base case."
    normalized = normalize_theory_markdown(raw)

    assert "\\n" not in normalized
    assert "\\r" not in normalized
    assert normalized.splitlines()[0] == "## Recursion"
    assert "### Base Case" in normalized.splitlines()
    assert "Always define a base case." in normalized.splitlines()


def test_normalize_theory_markdown_preserves_latex_commands_starting_with_n():
    raw = "## Gradient\\n\\nFormula: $\\nabla f(x) \\neq 0$ and $x \\notin S$."
    normalized = normalize_theory_markdown(raw)

    assert normalized.startswith("## Gradient\n\nFormula: ")
    assert r"\nabla f(x)" in normalized
    assert r"\neq 0" in normalized
    assert r"\notin S" in normalized


def test_normalize_theory_markdown_strips_trailing_duplicate_key_takeaways():
    raw = (
        "## Overview\\n\\nStacks follow LIFO [Lecture.pdf - Trang 4].\\n\\n"
        "## Key Takeaways:\\n- Push is O(1)\\n- Pop is O(1)"
    )

    stripped = normalize_theory_markdown(raw, has_key_takeaways=True)
    assert "Stacks follow LIFO [Lecture.pdf - Trang 4]." in stripped
    assert "Key Takeaways" not in stripped
    assert "Push is O(1)" not in stripped

    kept = normalize_theory_markdown(raw, has_key_takeaways=False)
    assert "Key Takeaways" in kept


def test_sanitize_task_content_normalizes_legacy_theory_record():
    legacy = {
        "markdownContent": "## Title\\n\\nBody text\\n\\n**Key Takeaways:**\\n- Point 1",
        "keyTakeaways": ["Point 1"],
    }
    sanitized = _sanitize_task_content("theory", legacy)

    assert sanitized["markdownContent"] == "## Title\n\nBody text"
    assert sanitized["keyTakeaways"] == ["Point 1"]
