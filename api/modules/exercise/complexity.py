from __future__ import annotations

from dataclasses import dataclass
import re

_CONTROL_KEYWORDS = frozenset(
    {
        "if",
        "else",
        "for",
        "while",
        "do",
        "switch",
        "catch",
        "return",
        "sizeof",
        "alignof",
        "decltype",
        "static_cast",
        "dynamic_cast",
        "reinterpret_cast",
        "const_cast",
        "main",
    }
)

_LOG_STEP_PATTERNS = (
    re.compile(r">>=\s*\d+\b"),
    re.compile(r"<<=\s*\d+\b"),
    re.compile(r"/=\s*(?:[2-9]|\d{2,})\b"),
    re.compile(r"\*=\s*(?:[2-9]|\d{2,})\b"),
    re.compile(r"\bmid\s*="),
    re.compile(r"\b([A-Za-z_]\w*)\s*=\s*\1\s*(?:/\s*(?:[2-9]|\d{2,})|>>\s*\d+|\*\s*(?:[2-9]|\d{2,})|<<\s*\d+)\b"),
    re.compile(r"\b([A-Za-z_]\w*)\s*=\s*\(\s*[A-Za-z_]\w*\s*\+\s*[A-Za-z_]\w*\s*\)\s*(?:/\s*2|>>\s*1)"),
)

_SORT_PATTERN = re.compile(r"\b(?:std::)?(?:stable_sort|sort|partial_sort|nth_element|make_heap)\s*\(")

_DYNAMIC_CONTAINER_PATTERN = re.compile(
    r"\b(?:std::)?(?:vector|unordered_map|unordered_set|map|set|multiset|multimap|deque|queue|stack|priority_queue|list)\s*<"
)
_HEAP_ALLOC_PATTERN = re.compile(r"\b(?:new\s+\w+\s*\[|malloc\s*\(|calloc\s*\()")
_ARRAY_2D_PATTERN = re.compile(r"\b\w+\s*\[\s*\d{2,}\s*\]\s*\[\s*\d{2,}\s*\]")
_ARRAY_1D_LARGE_PATTERN = re.compile(r"\b\w+\s*\[\s*(?:[A-Za-z_]\w*|\d{3,})\s*\]")


@dataclass(frozen=True)
class ComplexityEstimate:
    time_complexity: str
    space_complexity: str
    note: str


def _strip_comments_strings_and_preprocessor(code: str) -> str:
    result: list[str] = []
    i = 0
    n = len(code)
    while i < n:
        ch = code[i]
        if ch == "#" and (i == 0 or code[i - 1] == "\n"):
            while i < n and code[i] != "\n":
                i += 1
            continue
        if ch == "/" and i + 1 < n and code[i + 1] == "/":
            i += 2
            while i < n and code[i] != "\n":
                i += 1
            continue
        if ch == "/" and i + 1 < n and code[i + 1] == "*":
            i += 2
            while i + 1 < n and not (code[i] == "*" and code[i + 1] == "/"):
                i += 1
            i += 2
            result.append(" ")
            continue
        if ch in ('"', "'"):
            quote = ch
            result.append(" ")
            i += 1
            while i < n:
                if code[i] == "\\" and i + 1 < n:
                    i += 2
                    continue
                if code[i] == quote:
                    i += 1
                    break
                i += 1
            continue
        result.append(ch)
        i += 1
    return "".join(result)


def _find_matching_delim(text: str, open_idx: int, open_ch: str, close_ch: str) -> int:
    depth = 0
    for idx in range(open_idx, len(text)):
        if text[idx] == open_ch:
            depth += 1
        elif text[idx] == close_ch:
            depth -= 1
            if depth == 0:
                return idx
    return len(text) - 1


def _strip_istream_extractions(snippet: str) -> str:
    return re.sub(
        r"\b(?:std::)?(?:cin|wcin|cout|wcout|cerr|clog|fin|in|ifs|ifstream|iss|istringstream|ss|stringstream|stream)\b[^;\n]*",
        " ",
        snippet,
    )


def _has_log_step(snippet: str) -> bool:
    sanitized = _strip_istream_extractions(snippet)
    return any(p.search(sanitized) for p in _LOG_STEP_PATTERNS)


def _extract_loops(cleaned: str) -> list[tuple[int, str, str]]:
    """Return list of (nesting_depth, header_text, body_text) for every loop."""
    loop_pattern = re.compile(r"\b(for|while|do)\b")
    spans: list[tuple[int, int, str, str]] = []
    n = len(cleaned)

    for match in loop_pattern.finditer(cleaned):
        kw = match.group(1)
        pos = match.end()
        while pos < n and cleaned[pos].isspace():
            pos += 1

        header = ""
        body_start = pos

        if kw in ("for", "while"):
            if kw == "while":
                prev_slice = cleaned[max(0, match.start() - 12) : match.start()].rstrip()
                if prev_slice.endswith("}"):
                    continue
            if pos >= n or cleaned[pos] != "(":
                continue
            close_paren = _find_matching_delim(cleaned, pos, "(", ")")
            header = cleaned[pos + 1 : close_paren]
            body_start = close_paren + 1
            while body_start < n and cleaned[body_start].isspace():
                body_start += 1
        else:
            if pos < n and cleaned[pos] != "{":
                continue

        if body_start >= n:
            continue

        if cleaned[body_start] == "{":
            body_end = _find_matching_delim(cleaned, body_start, "{", "}")
            body = cleaned[body_start + 1 : body_end]
            span_end = body_end
        else:
            semi = cleaned.find(";", body_start)
            span_end = semi if semi != -1 else n - 1
            body = cleaned[body_start : span_end + 1]

        if kw == "do":
            after = cleaned[span_end + 1 :]
            while_match = re.match(r"\s*while\s*\(", after)
            if while_match:
                open_p = span_end + 1 + while_match.end() - 1
                close_p = _find_matching_delim(cleaned, open_p, "(", ")")
                header = cleaned[open_p + 1 : close_p]
                span_end = close_p

        spans.append((match.start(), span_end, header, body))

    loops: list[tuple[int, str, str]] = []
    for idx, (start, end, header, body) in enumerate(spans):
        depth = 1
        for other_idx, (o_start, o_end, _, _) in enumerate(spans):
            if other_idx != idx and o_start < start and end <= o_end:
                depth += 1
        loops.append((depth, header, body))

    return loops


def _analyze_recursion(cleaned: str) -> tuple[bool, int, bool]:
    """Return (is_recursive, max_self_calls_in_func, has_halving_in_recursive_func)."""
    func_pattern = re.compile(
        r"\b([A-Za-z_]\w*)\s*\(([^;{}]*)\)\s*(?:const\s*)?\{"
    )
    is_recursive = False
    max_calls = 0
    has_halving = False

    for match in func_pattern.finditer(cleaned):
        name = match.group(1)
        if name in _CONTROL_KEYWORDS:
            continue
        brace_open = match.end() - 1
        brace_close = _find_matching_delim(cleaned, brace_open, "{", "}")
        body = cleaned[brace_open + 1 : brace_close]
        self_calls = re.findall(rf"\b{re.escape(name)}\s*\(", body)
        if self_calls:
            is_recursive = True
            if len(self_calls) > max_calls:
                max_calls = len(self_calls)
            if _has_log_step(body) or re.search(
                rf"\b{re.escape(name)}\s*\([^)]*(?:/\s*(?:[2-9]|\d{{2,}})\b|>>\s*\d+\b|\bmid\b)",
                body,
            ):
                has_halving = True

    return is_recursive, max_calls, has_halving


def estimate_cpp_complexity(code: str) -> ComplexityEstimate:
    """Statically estimate C++ Time & Space Complexity without false O(log N)."""
    if not code or not code.strip():
        return ComplexityEstimate("O(1)", "O(1)", "Constant-time execution.")

    cleaned = _strip_comments_strings_and_preprocessor(code)
    loops = _extract_loops(cleaned)
    is_recursive, rec_calls, rec_halving = _analyze_recursion(cleaned)
    has_sort = bool(_SORT_PATTERN.search(cleaned))

    max_loop_depth = max((depth for depth, _, _ in loops), default=0)

    # Space complexity estimation
    if _ARRAY_2D_PATTERN.search(cleaned):
        space_complexity = "O(N^2)"
    elif _DYNAMIC_CONTAINER_PATTERN.search(cleaned) or _HEAP_ALLOC_PATTERN.search(cleaned) or _ARRAY_1D_LARGE_PATTERN.search(cleaned):
        space_complexity = "O(N)"
    elif is_recursive:
        space_complexity = "O(log N)" if (rec_calls == 1 and rec_halving) else "O(N)"
    else:
        space_complexity = "O(1)"

    # Time complexity estimation
    if max_loop_depth == 0 and not is_recursive:
        if has_sort:
            return ComplexityEstimate("O(N log N)", space_complexity, "Dominated by standard sorting.")
        return ComplexityEstimate("O(1)", space_complexity, "Constant-time operations without loops or recursion.")

    if max_loop_depth == 0 and is_recursive:
        if rec_calls >= 2:
            time_c = "O(N)" if rec_halving else "O(2^N)"
            note = "Divide-and-conquer recursion." if rec_halving else "Branching recursion."
        else:
            time_c = "O(log N)" if rec_halving else "O(N)"
            note = "Logarithmic recursive reduction." if rec_halving else "Linear recursion."
        return ComplexityEstimate(time_c, space_complexity, note)

    if max_loop_depth == 1:
        if is_recursive and rec_calls >= 2 and rec_halving:
            return ComplexityEstimate("O(N log N)", space_complexity, "Divide-and-conquer with linear pass.")
        if has_sort:
            return ComplexityEstimate("O(N log N)", space_complexity, "Dominated by sorting.")
        all_loops_log = all(_has_log_step(f"{hdr}\n{body}") for _, hdr, body in loops)
        if all_loops_log:
            return ComplexityEstimate("O(log N)", space_complexity, "Logarithmic step inside loop.")
        return ComplexityEstimate("O(N)", space_complexity, "Single linear pass.")

    if max_loop_depth == 2:
        inner_loops = [(hdr, body) for depth, hdr, body in loops if depth == 2]
        if inner_loops and all(_has_log_step(f"{hdr}\n{body}") for hdr, body in inner_loops):
            return ComplexityEstimate("O(N log N)", space_complexity, "Linear outer loop with logarithmic inner loop.")
        return ComplexityEstimate("O(N^2)", space_complexity, "Nested loops detected.")

    return ComplexityEstimate(f"O(N^{max_loop_depth})", space_complexity, f"Nested loops (depth {max_loop_depth}).")
