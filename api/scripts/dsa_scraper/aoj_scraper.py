from __future__ import annotations

import html
import logging
import re
import time
from dataclasses import dataclass
from typing import Iterable

import httpx

from scripts.dsa_scraper.schema import (
    AOJ_COURSE_IDS,
    ComplexityInfo,
    DEFAULT_AOJ_COURSES,
    ProblemExample,
    ReferenceSolutionMeta,
    ScrapedDSAProblem,
    TaskContent,
    TestCaseItem,
    resolve_aoj_topic,
)

logger = logging.getLogger(__name__)

AOJ_API_BASE = "https://onlinejudge.u-aizu.ac.jp/api"
AOJ_DATA_BASE = "https://judgedat.u-aizu.ac.jp"
AOJ_WEB_BASE = "https://onlinejudge.u-aizu.ac.jp/courses"

CURATED_COURSE_PROBLEMS: dict[str, tuple[str, ...]] = {
    "ITP1": (
        "ITP1_2_C",
        "ITP1_3_D",
        "ITP1_6_B",
        "ITP1_9_D",
        "ITP1_11_A",
        "ITP1_1_D",
        "ITP1_4_C",
        "ITP1_5_C",
        "ITP1_7_C",
        "ITP1_8_D",
        "ITP1_11_C",
        "ITP1_10_C",
    ),
    "ALDS1": (
        "ALDS1_3_A",
        "ALDS1_3_C",
        "ALDS1_8_A",
        "ALDS1_10_C",
        "ALDS1_11_B",
        "ALDS1_3_B",
        "ALDS1_1_A",
        "ALDS1_4_B",
        "ALDS1_7_A",
        "ALDS1_9_B",
        "ALDS1_5_B",
        "ALDS1_12_A",
        "ALDS1_2_A",
        "ALDS1_6_C",
        "ALDS1_15_C",
    ),
    "ITP2": (
        "ITP2_1_A",
        "ITP2_1_C",
        "ITP2_2_B",
        "ITP2_6_C",
        "ITP2_8_A",
        "ITP2_1_B",
        "ITP2_2_A",
        "ITP2_2_C",
        "ITP2_5_A",
        "ITP2_7_A",
        "ITP2_10_C",
        "ITP2_11_A",
    ),
    "DSL": (
        "DSL_1_A",
        "DSL_2_A",
        "DSL_2_B",
        "DSL_3_A",
        "DSL_5_A",
        "DSL_1_B",
        "DSL_2_D",
        "DSL_2_F",
        "DSL_3_C",
        "DSL_4_A",
        "DSL_2_E",
        "DSL_3_B",
    ),
    "GRL": (
        "GRL_1_A",
        "GRL_2_A",
        "GRL_3_A",
        "GRL_4_B",
        "GRL_5_C",
        "GRL_1_B",
        "GRL_3_C",
        "GRL_5_A",
        "GRL_6_A",
        "GRL_7_A",
    ),
}

_CPP_LANG_PRIORITY: dict[str, int] = {
    "C++17": 0,
    "C++20": 1,
    "C++23": 2,
    "C++14": 3,
    "C++11": 4,
    "C++": 5,
}


@dataclass(frozen=True)
class AOJProblemRef:
    problem_id: str
    title: str
    course_id: int
    course_code: str
    course_type: str
    topic_short_name: str
    topic_name: str
    topic_serial: int
    time_limit_sec: float | None = None
    memory_limit_kb: int | None = None

    @property
    def web_url(self) -> str:
        section = "library" if self.course_type == "library" else "lesson"
        return (
            f"{AOJ_WEB_BASE}/{section}/{self.course_id}/"
            f"{self.course_code}/{self.topic_serial}/{self.problem_id}"
        )


def select_diverse_problems(
    course_payload: dict,
    *,
    limit_per_course: int = 10,
) -> list[AOJProblemRef]:
    """Select diverse problems across a course's topics, prioritizing iconic DSA tasks."""
    course = course_payload.get("course", course_payload)
    course_id = int(course["id"])
    course_code = str(course["shortName"])
    course_type = str(course.get("type") or "lesson")
    topics = course.get("topics") or []

    by_id: dict[str, AOJProblemRef] = {}
    topic_queues: list[list[AOJProblemRef]] = []

    for topic in topics:
        topic_short = str(topic.get("shortName") or course_code)
        topic_name = str(topic.get("name") or topic_short)
        topic_serial = int(topic.get("serial") or 1)
        queue: list[AOJProblemRef] = []
        for prob in topic.get("problems") or []:
            if prob.get("available") == 0:
                continue
            ref = AOJProblemRef(
                problem_id=str(prob["id"]),
                title=str(prob["name"]),
                course_id=course_id,
                course_code=course_code,
                course_type=course_type,
                topic_short_name=topic_short,
                topic_name=topic_name,
                topic_serial=topic_serial,
                time_limit_sec=prob.get("problemTimeLimit"),
                memory_limit_kb=prob.get("problemMemoryLimit"),
            )
            by_id[ref.problem_id] = ref
            queue.append(ref)
        if queue:
            topic_queues.append(queue)

    if limit_per_course <= 0:
        return [ref for q in topic_queues for ref in q]

    selected: list[AOJProblemRef] = []
    seen: set[str] = set()

    for pid in CURATED_COURSE_PROBLEMS.get(course_code, ()):
        if len(selected) >= limit_per_course:
            break
        ref = by_id.get(pid)
        if ref and pid not in seen:
            selected.append(ref)
            seen.add(pid)

    depth = 0
    while len(selected) < limit_per_course:
        added_this_round = False
        for queue in topic_queues:
            if depth < len(queue):
                ref = queue[depth]
                if ref.problem_id not in seen:
                    selected.append(ref)
                    seen.add(ref.problem_id)
                    added_this_round = True
                    if len(selected) >= limit_per_course:
                        break
        if not added_this_round:
            break
        depth += 1

    return selected


def _clean_html_fragment(raw_html: str) -> str:
    text = re.sub(r"<!--.*?-->", "", raw_html, flags=re.S)
    text = re.sub(r"<\s*sup[^>]*>(.*?)<\s*/\s*sup\s*>", r"^\1", text, flags=re.S | re.I)
    text = re.sub(r"<\s*sub[^>]*>(.*?)<\s*/\s*sub\s*>", r"_\1", text, flags=re.S | re.I)
    text = re.sub(r"<\s*br\s*/?\s*>", "\n", text, flags=re.I)
    text = re.sub(r"</p>\s*<p[^>]*>", "\n\n", text, flags=re.I)
    text = re.sub(r"<li[^>]*>", "- ", text, flags=re.I)
    text = re.sub(r"</li>", "\n", text, flags=re.I)
    text = re.sub(r"<code[^>]*>(.*?)</code>", r"`\1`", text, flags=re.S | re.I)
    text = re.sub(r"<pre[^>]*>(.*?)</pre>", _format_pre_block, text, flags=re.S | re.I)
    text = re.sub(r"<[^>]+>", "", text)
    text = html.unescape(text)
    for src, dst in (
        ("≤", "<="),
        ("≥", ">="),
        ("≠", "!="),
        ("×", "*"),
        ("\\leq", "<="),
        ("\\le", "<="),
        ("\\geq", ">="),
        ("\\ge", ">="),
        ("\\neq", "!="),
        ("\\times", "*"),
    ):
        text = text.replace(src, dst)
    lines = [line.rstrip() for line in text.splitlines()]
    collapsed = "\n".join(lines)
    collapsed = re.sub(r"\n{3,}", "\n\n", collapsed)
    return collapsed.strip()


def _format_pre_block(match: re.Match[str]) -> str:
    inner = html.unescape(re.sub(r"<[^>]+>", "", match.group(1))).strip("\n")
    return f"\n```\n{inner}\n```\n"


def _extract_constraints(body_html: str) -> list[str]:
    li_items = re.findall(r"<li[^>]*>(.*?)</li>", body_html, flags=re.S | re.I)
    if li_items:
        items = [_clean_html_fragment(li) for li in li_items]
        return [item for item in items if item]
    cleaned = _clean_html_fragment(body_html)
    return [line.strip("- ").strip() for line in cleaned.splitlines() if line.strip()]


def _extract_pre_blocks(fragment_html: str) -> list[str]:
    blocks: list[str] = []
    for raw in re.findall(r"<pre[^>]*>(.*?)</pre>", fragment_html, flags=re.S | re.I):
        text = re.sub(r"<[^>]+>", "", raw)
        text = html.unescape(text).replace("\r\n", "\n").lstrip("\n")
        if text and not text.endswith("\n"):
            text += "\n"
        blocks.append(text)
    return blocks


def _normalize_io(text: str | None) -> str:
    if not text:
        return ""
    norm = text.replace("\r\n", "\n").lstrip("\n")
    if norm and not norm.endswith("\n"):
        norm += "\n"
    return norm


def parse_aoj_description_html(raw_html: str) -> dict:
    """Parse AOJ English description HTML into structured statement sections & fallback samples."""
    cleaned = re.sub(r"<!--.*?-->", "", raw_html, flags=re.S)
    parts = re.split(r"<h[1-3][^>]*>(.*?)</h[1-3]>", cleaned, flags=re.S | re.I)

    description_parts: list[str] = []
    if parts and parts[0].strip():
        lead = _clean_html_fragment(parts[0])
        if lead:
            description_parts.append(lead)

    input_format = ""
    output_format = ""
    constraints: list[str] = []
    sample_inputs: list[str] = []
    sample_outputs: list[str] = []

    for idx in range(1, len(parts) - 1, 2):
        heading_raw = _clean_html_fragment(parts[idx])
        heading = heading_raw.lower()
        body = parts[idx + 1]

        if "sample input" in heading:
            sample_inputs.extend(_extract_pre_blocks(body))
        elif "sample output" in heading:
            sample_outputs.extend(_extract_pre_blocks(body))
        elif heading in ("input", "input format") or heading.startswith("input "):
            input_format = _clean_html_fragment(body)
        elif heading in ("output", "output format") or heading.startswith("output "):
            output_format = _clean_html_fragment(body)
        elif "constraint" in heading:
            constraints.extend(_extract_constraints(body))
        elif heading in ("notes", "note", "hint"):
            note_text = _clean_html_fragment(body)
            if note_text:
                description_parts.append(f"**{heading_raw}:**\n{note_text}")
        else:
            section_text = _clean_html_fragment(body)
            if section_text:
                description_parts.append(section_text)

    fallback_samples = [
        (inp, out)
        for inp, out in zip(sample_inputs, sample_outputs)
    ]

    return {
        "description": "\n\n".join(description_parts).strip(),
        "inputFormat": input_format or "Standard input (see problem description).",
        "outputFormat": output_format or "Standard output.",
        "constraints": constraints,
        "fallbackSamples": fallback_samples,
    }


def infer_difficulty(success_rate: float | None, course_code: str) -> str:
    if success_rate is not None and success_rate > 0:
        if success_rate >= 50.0:
            return "Easy"
        if success_rate >= 25.0:
            return "Medium"
        return "Hard"
    return "Easy" if course_code == "ITP1" else "Medium"


def build_starter_code(ref: AOJProblemRef, topic_slug: str) -> str:
    headers = ["<iostream>", "<vector>", "<string>", "<algorithm>"]
    extra_by_slug = {
        "elementary-data-structures": ["<stack>", "<queue>", "<list>"],
        "stl-containers": ["<vector>", "<deque>", "<list>"],
        "sets-maps": ["<set>", "<map>", "<unordered_map>"],
        "searching-hashing": ["<unordered_set>", "<unordered_map>"],
        "heaps": ["<queue>"],
        "graphs": ["<queue>", "<utility>"],
        "trees": ["<vector>"],
        "binary-search-trees": ["<memory>"],
        "disjoint-set": ["<numeric>"],
        "range-queries": ["<climits>"],
        "bitwise": ["<bitset>"],
    }
    for header in extra_by_slug.get(topic_slug, []):
        if header not in headers:
            headers.append(header)

    if ref.course_code == "ITP1" and ref.topic_short_name == "ITP1_11":
        return (
            "#include <iostream>\n"
            "#include <vector>\n"
            "#include <string>\n"
            "using namespace std;\n\n"
            "struct Dice {\n"
            "    // TODO: Define state and methods for the structure/class\n"
            "};\n\n"
            "int main() {\n"
            "    ios::sync_with_stdio(false);\n"
            "    cin.tie(nullptr);\n\n"
            "    // TODO: Write your solution here\n"
            "    return 0;\n"
            "}\n"
        )

    include_lines = "\n".join(f"#include {h}" for h in headers)
    return (
        f"{include_lines}\n"
        "using namespace std;\n\n"
        "int main() {\n"
        "    ios::sync_with_stdio(false);\n"
        "    cin.tie(nullptr);\n\n"
        "    // TODO: Write your solution here\n"
        "    return 0;\n"
        "}\n"
    )


def select_hidden_headers(
    headers: list[dict],
    *,
    max_hidden: int = 6,
    max_tc_bytes: int = 65536,
) -> list[dict]:
    """Filter headers by size and pick evenly distributed cases across small/medium/large."""
    if max_hidden <= 0:
        return []

    eligible = [
        h for h in headers
        if int(h.get("inputSize", 0)) <= max_tc_bytes
        and int(h.get("outputSize", 0)) <= max_tc_bytes
        and (int(h.get("inputSize", 0)) + int(h.get("outputSize", 0))) <= max_tc_bytes * 2
    ]
    if len(eligible) <= max_hidden:
        return eligible

    eligible_sorted = sorted(
        eligible,
        key=lambda h: (int(h.get("inputSize", 0)) + int(h.get("outputSize", 0)), int(h.get("serial", 0))),
    )
    step = (len(eligible_sorted) - 1) / (max_hidden - 1) if max_hidden > 1 else 0
    picked_indices: list[int] = []
    for i in range(max_hidden):
        idx = round(i * step)
        if idx not in picked_indices:
            picked_indices.append(idx)
    return [eligible_sorted[idx] for idx in picked_indices]


_C_STYLE_RE = re.compile(
    r"(?:<\s*(?:stdio|stdlib|string|ctype|math)\.h\s*>|<\s*cstdio\s*>|"
    r"\b(?:scanf|printf|sscanf|sprintf|fprintf|malloc|calloc|realloc|free|gets|fgets|puts)\s*\()"
)
_CPP_IO_RE = re.compile(r"<\s*iostream\s*>|\b(?:cin|cout)\b")


def is_pure_cpp_code(source_code: str) -> bool:
    """Return True if source uses C++ iostream/STL without C-style stdio/malloc."""
    return bool(_CPP_IO_RE.search(source_code)) and not bool(_C_STYLE_RE.search(source_code))


def score_solution_source(review: dict) -> tuple[int, int, int, int, int]:
    """Lower tuple is better: pure C++ > standard headers > modern C++ > compact size."""
    code = str(review.get("sourceCode") or "")
    has_c_style = 1 if _C_STYLE_RE.search(code) else 0
    lacks_cpp_io = 0 if _CPP_IO_RE.search(code) else 1
    uses_bits_header = 1 if "bits/stdc++.h" in code else 0
    lang_rank = _CPP_LANG_PRIORITY.get(str(review.get("language") or ""), 99)
    code_len = len(code)
    return (has_c_style, lacks_cpp_io, uses_bits_header, lang_rank, code_len)


def rank_solution_candidates(solutions: list[dict]) -> list[dict]:
    """Pick clean, public C++ AC submissions ranked by C++ standard, readability, and speed."""
    cpp_public = [
        s for s in solutions
        if s.get("policy") == "public"
        and str(s.get("language") or "") in _CPP_LANG_PRIORITY
        and 40 <= int(s.get("codeSize") or 0) <= 6000
    ]

    def _score(s: dict) -> tuple[int, int, int, int]:
        lang_rank = _CPP_LANG_PRIORITY.get(str(s.get("language") or ""), 99)
        code_size = int(s.get("codeSize") or 9999)
        size_penalty = 0 if 120 <= code_size <= 2800 else 1
        cpu_time = int(s.get("cpuTime") or 0)
        return (lang_rank, size_penalty, cpu_time, code_size)

    return sorted(cpp_public, key=_score)


def build_problem_from_api_payloads(
    ref: AOJProblemRef,
    *,
    desc_payload: dict,
    sample_cases_raw: list[dict],
    hidden_cases_raw: list[dict],
    solution_review: dict | None,
) -> ScrapedDSAProblem | None:
    parsed_html = parse_aoj_description_html(str(desc_payload.get("html") or ""))
    if not parsed_html["description"]:
        return None

    test_cases: list[TestCaseItem] = []
    examples: list[ProblemExample] = []
    seen_pairs: set[tuple[str, str]] = set()

    if sample_cases_raw:
        for idx, sample in enumerate(sample_cases_raw, start=1):
            inp = _normalize_io(sample.get("in"))
            exp = _normalize_io(sample.get("out"))
            seen_pairs.add((inp, exp))
            test_cases.append(
                TestCaseItem(label=f"Sample {idx}", input=inp, expected=exp, isPublic=True)
            )
            examples.append(ProblemExample(input=inp, output=exp, explanation=""))
    else:
        for idx, (inp, exp) in enumerate(parsed_html["fallbackSamples"], start=1):
            seen_pairs.add((inp, exp))
            test_cases.append(
                TestCaseItem(label=f"Sample {idx}", input=inp, expected=exp, isPublic=True)
            )
            examples.append(ProblemExample(input=inp, output=exp, explanation=""))

    hidden_idx = 0
    for hidden in hidden_cases_raw:
        inp = _normalize_io(hidden.get("in"))
        exp = _normalize_io(hidden.get("out"))
        if (inp, exp) in seen_pairs:
            continue
        seen_pairs.add((inp, exp))
        hidden_idx += 1
        test_cases.append(
            TestCaseItem(
                label=f"Hidden {hidden_idx}",
                input=inp,
                expected=exp,
                isPublic=False,
            )
        )

    if not test_cases:
        return None

    constraints = list(parsed_html["constraints"])
    time_limit = desc_payload.get("time_limit") or ref.time_limit_sec
    memory_limit = desc_payload.get("memory_limit") or ref.memory_limit_kb
    if time_limit is not None:
        constraints.append(f"Time limit: {time_limit} s")
    if memory_limit is not None:
        constraints.append(f"Memory limit: {int(memory_limit) // 1024} MB")

    topic_slug, topic_label = resolve_aoj_topic(ref.topic_short_name, ref.topic_name)
    success_rate = desc_payload.get("successRate")
    difficulty = infer_difficulty(
        float(success_rate) if success_rate is not None else None,
        ref.course_code,
    )

    solution_code: str | None = None
    solution_language: str | None = None
    ref_meta: ReferenceSolutionMeta | None = None
    if solution_review and solution_review.get("sourceCode"):
        solution_code = str(solution_review["sourceCode"]).replace("\r\n", "\n")
        solution_language = str(solution_review.get("language") or "C++")
        ref_meta = ReferenceSolutionMeta(
            language=solution_language,
            judgeId=int(solution_review["judgeId"]),
            author=str(solution_review.get("userId") or ""),
            cpuTimeMs=solution_review.get("cpuTime"),
            memoryKb=solution_review.get("memory"),
        )

    tags = list(
        dict.fromkeys(
            [
                ref.course_code.lower(),
                ref.topic_short_name.lower(),
                topic_slug,
            ]
        )
    )

    content = TaskContent(
        language="C++",
        fileName="solution.cpp",
        difficulty=difficulty,
        description=parsed_html["description"],
        inputFormat=parsed_html["inputFormat"],
        outputFormat=parsed_html["outputFormat"],
        constraints=constraints,
        examples=examples,
        starterCode=build_starter_code(ref, topic_slug),
        testCases=test_cases,
        referenceSolution=ref_meta,
        analysis=ComplexityInfo(
            timeLimitSec=float(time_limit) if time_limit is not None else None,
            memoryLimitKb=int(memory_limit) if memory_limit is not None else None,
            solvedUser=desc_payload.get("solvedUser"),
            successRate=round(float(success_rate), 2) if success_rate is not None else None,
        ),
    )

    return ScrapedDSAProblem(
        id=f"aoj-{ref.problem_id}",
        course_code=ref.course_code,
        topic_slug=topic_slug,
        topic_label=topic_label,
        difficulty=difficulty,
        title=ref.title,
        source="aoj",
        source_url=ref.web_url,
        tags=tags,
        solution_code=solution_code,
        solution_language=solution_language,
        content=content,
    )


def scrape_aoj(
    *,
    courses: Iterable[str] = DEFAULT_AOJ_COURSES,
    limit_per_course: int = 5,
    max_hidden: int = 6,
    max_tc_bytes: int = 65536,
    delay_seconds: float = 0.25,
) -> list[ScrapedDSAProblem]:
    headers = {"User-Agent": "OffByOne-Educational-Scraper/2.0"}
    problems: list[ScrapedDSAProblem] = []

    with httpx.Client(headers=headers, timeout=25.0, follow_redirects=True) as client:
        for course_code in courses:
            code = course_code.strip().upper()
            course_id = AOJ_COURSE_IDS.get(code)
            if course_id is None:
                logger.warning("Unknown AOJ course code '%s', skipping.", course_code)
                continue

            course_payload = _get_json_with_retry(client, f"{AOJ_API_BASE}/courses/{course_id}")
            refs = select_diverse_problems(course_payload, limit_per_course=limit_per_course)
            logger.info("Course %s: selected %d problems.", code, len(refs))

            for idx, ref in enumerate(refs):
                if idx > 0 and delay_seconds > 0:
                    time.sleep(delay_seconds)
                try:
                    problem = _scrape_single_problem(
                        client,
                        ref,
                        max_hidden=max_hidden,
                        max_tc_bytes=max_tc_bytes,
                    )
                    if problem is not None:
                        problems.append(problem)
                        pub_cnt = sum(1 for tc in problem.content.testCases if tc.isPublic)
                        hid_cnt = len(problem.content.testCases) - pub_cnt
                        logger.info(
                            "Scraped %s (%s): %d sample, %d hidden, solution=%s",
                            problem.id,
                            problem.topic_slug,
                            pub_cnt,
                            hid_cnt,
                            problem.solution_language or "None",
                        )
                    else:
                        logger.warning("Skipped %s: incomplete statement or test cases.", ref.problem_id)
                except Exception as exc:
                    logger.warning("Failed scraping %s: %s", ref.problem_id, exc)

    return problems


def _scrape_single_problem(
    client: httpx.Client,
    ref: AOJProblemRef,
    *,
    max_hidden: int,
    max_tc_bytes: int,
) -> ScrapedDSAProblem | None:
    desc_payload = _get_json_with_retry(
        client, f"{AOJ_API_BASE}/resources/descriptions/en/{ref.problem_id}"
    )

    sample_cases_raw: list[dict] = []
    try:
        raw_samples = _get_json_with_retry(
            client, f"{AOJ_DATA_BASE}/testcases/samples/{ref.problem_id}"
        )
        if isinstance(raw_samples, list):
            sample_cases_raw = raw_samples
    except httpx.HTTPError as exc:
        logger.debug("Sample endpoint unavailable for %s: %s", ref.problem_id, exc)

    hidden_cases_raw: list[dict] = []
    try:
        header_resp = _get_json_with_retry(
            client, f"{AOJ_DATA_BASE}/testcases/{ref.problem_id}/header"
        )
        headers_list = header_resp.get("headers") or []
        picked = select_hidden_headers(
            headers_list,
            max_hidden=max_hidden,
            max_tc_bytes=max_tc_bytes,
        )
        for item in picked:
            serial = item["serial"]
            tc_data = _get_json_with_retry(
                client, f"{AOJ_DATA_BASE}/testcases/{ref.problem_id}/{serial}"
            )
            if isinstance(tc_data, dict):
                hidden_cases_raw.append(tc_data)
    except httpx.HTTPError as exc:
        logger.warning("Failed fetching hidden tests for %s: %s", ref.problem_id, exc)

    solution_review: dict | None = None
    try:
        fetched_reviews: list[dict] = []
        seen_judge_ids: set[int] = set()
        for page_size in (100, 250):
            sols = _get_json_with_retry(
                client, f"{AOJ_API_BASE}/solutions/problems/{ref.problem_id}?size={page_size}"
            )
            candidates = rank_solution_candidates(sols if isinstance(sols, list) else [])
            for cand in candidates[:30]:
                judge_id = cand.get("judgeId")
                if not judge_id or int(judge_id) in seen_judge_ids:
                    continue
                seen_judge_ids.add(int(judge_id))
                review = _get_json_with_retry(client, f"{AOJ_API_BASE}/reviews/{judge_id}")
                if isinstance(review, dict) and review.get("sourceCode"):
                    fetched_reviews.append(review)
                    code_str = str(review["sourceCode"])
                    if is_pure_cpp_code(code_str) and "bits/stdc++.h" not in code_str:
                        solution_review = review
                        break
            if solution_review is not None or any(
                is_pure_cpp_code(str(r.get("sourceCode") or "")) for r in fetched_reviews
            ):
                break
        if solution_review is None and fetched_reviews:
            solution_review = min(fetched_reviews, key=score_solution_source)
    except httpx.HTTPError as exc:
        logger.warning("Failed fetching solution for %s: %s", ref.problem_id, exc)

    return build_problem_from_api_payloads(
        ref,
        desc_payload=desc_payload,
        sample_cases_raw=sample_cases_raw,
        hidden_cases_raw=hidden_cases_raw,
        solution_review=solution_review,
    )


def _get_json_with_retry(client: httpx.Client, url: str, retries: int = 2) -> dict | list:
    last_exc: Exception | None = None
    for attempt in range(retries + 1):
        try:
            resp = client.get(url)
            resp.raise_for_status()
            return resp.json()
        except (httpx.HTTPError, ValueError) as exc:
            last_exc = exc
            if attempt < retries:
                time.sleep(1.0 * (attempt + 1))
    assert last_exc is not None
    raise last_exc
