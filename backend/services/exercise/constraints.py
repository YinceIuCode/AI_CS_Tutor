from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class ConstraintViolation:
    reason: str
    violated_item: str
    rule_summary: str = ""


_INCLUDE_RE = re.compile(r'^\s*#\s*include\s*([<"][^>"]+[>"])', re.MULTILINE)


def normalize_header(header: str) -> str:
    cleaned = str(header or "").strip()
    if not cleaned:
        return ""
    if (cleaned.startswith("<") and cleaned.endswith(">")) or (
        cleaned.startswith('"') and cleaned.endswith('"')
    ):
        inner = cleaned[1:-1].strip()
        return f"<{inner}>"
    return f"<{cleaned}>"


def extract_library_constraints(content: Any) -> dict[str, Any] | None:
    if not isinstance(content, dict):
        return None
    raw = content.get("constraints")
    if not isinstance(raw, dict):
        raw = content.get("libraryConstraints")
    if not isinstance(raw, dict):
        return None

    allowed = [
        normalize_header(h)
        for h in (raw.get("allowed_headers") or [])
        if isinstance(h, str) and h.strip()
    ]
    forbidden_headers = [
        normalize_header(h)
        for h in (raw.get("forbidden_headers") or [])
        if isinstance(h, str) and h.strip()
    ]
    forbidden_keywords = [
        str(k).strip()
        for k in (raw.get("forbidden_keywords") or [])
        if isinstance(k, str) and k.strip()
    ]
    rule_summary = str(raw.get("rule_summary") or "").strip()

    if not allowed and not forbidden_headers and not forbidden_keywords and not rule_summary:
        return None

    return {
        "allowed_headers": list(dict.fromkeys(allowed)),
        "forbidden_headers": list(dict.fromkeys(forbidden_headers)),
        "forbidden_keywords": list(dict.fromkeys(forbidden_keywords)),
        "rule_summary": rule_summary,
    }


def strip_cpp_comments(code: str) -> str:
    """Strip C/C++ // and /* ... */ comments while preserving string/char literals."""
    result: list[str] = []
    i = 0
    n = len(code)
    in_string = False
    in_char = False
    in_line_comment = False
    in_block_comment = False

    while i < n:
        ch = code[i]
        nxt = code[i + 1] if i + 1 < n else ""

        if in_line_comment:
            if ch == "\n":
                in_line_comment = False
                result.append("\n")
            i += 1
            continue

        if in_block_comment:
            if ch == "*" and nxt == "/":
                in_block_comment = False
                result.append(" ")
                i += 2
            else:
                if ch == "\n":
                    result.append("\n")
                i += 1
            continue

        if in_string:
            result.append(ch)
            if ch == "\\" and i + 1 < n:
                result.append(nxt)
                i += 2
                continue
            if ch == '"':
                in_string = False
            i += 1
            continue

        if in_char:
            result.append(ch)
            if ch == "\\" and i + 1 < n:
                result.append(nxt)
                i += 2
                continue
            if ch == "'":
                in_char = False
            i += 1
            continue

        if ch == "/" and nxt == "/":
            in_line_comment = True
            i += 2
            continue
        if ch == "/" and nxt == "*":
            in_block_comment = True
            i += 2
            continue
        if ch == '"':
            in_string = True
            result.append(ch)
            i += 1
            continue
        if ch == "'":
            in_char = True
            result.append(ch)
            i += 1
            continue

        result.append(ch)
        i += 1

    return "".join(result)


def validate_cpp_constraints(
    code: str,
    content: Any,
) -> ConstraintViolation | None:
    constraints = extract_library_constraints(content)
    if not constraints:
        return None

    stripped = strip_cpp_comments(code or "")
    allowed_set = {h.lower() for h in constraints["allowed_headers"]}
    forbidden_set = {h.lower() for h in constraints["forbidden_headers"]}
    rule_summary = constraints["rule_summary"]

    for match in _INCLUDE_RE.finditer(stripped):
        raw_inc = match.group(1)
        normalized = normalize_header(raw_inc)
        norm_lower = normalized.lower()
        if norm_lower in forbidden_set:
            return ConstraintViolation(
                reason=f"Thư viện bị cấm: #include {normalized}",
                violated_item=normalized,
                rule_summary=rule_summary,
            )
        if allowed_set and norm_lower not in allowed_set:
            allowed_str = ", ".join(constraints["allowed_headers"])
            return ConstraintViolation(
                reason=f"Thư viện #include {normalized} không nằm trong danh sách được phép ({allowed_str})",
                violated_item=normalized,
                rule_summary=rule_summary,
            )

    for kw in constraints["forbidden_keywords"]:
        if kw in stripped:
            return ConstraintViolation(
                reason=f"Từ khóa/hàm bị cấm: '{kw}'",
                violated_item=kw,
                rule_summary=rule_summary,
            )

    return None


def format_constraints_for_tutor(content: Any) -> str:
    constraints = extract_library_constraints(content)
    if not constraints:
        return ""
    lines = ["STRICT C++ LIBRARY CONSTRAINTS FOR THIS PROBLEM (NEVER violate these in any hint or example):"]
    if constraints["allowed_headers"]:
        lines.append(f"- Allowed headers ONLY: {', '.join(constraints['allowed_headers'])}")
    if constraints["forbidden_headers"]:
        lines.append(f"- FORBIDDEN headers (NEVER suggest): {', '.join(constraints['forbidden_headers'])}")
    if constraints["forbidden_keywords"]:
        lines.append(f"- FORBIDDEN keywords/APIs (NEVER suggest): {', '.join(constraints['forbidden_keywords'])}")
    if constraints["rule_summary"]:
        lines.append(f"- Rule summary: {constraints['rule_summary']}")
    return "\n".join(lines)
