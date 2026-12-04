from __future__ import annotations

import html
import logging
import re
import time
from dataclasses import dataclass
from html.parser import HTMLParser
from typing import Iterable

import httpx

from scripts.dsa_scraper.schema import (
    CORE_DSA_TOPICS,
    DEFAULT_CPP_STARTER,
    ScrapedDSAProblem,
    TaskContent,
    TestCaseItem,
    resolve_topic_slug,
)

logger = logging.getLogger(__name__)

CSES_BASE_URL = "https://cses.fi"
CSES_INDEX_URL = f"{CSES_BASE_URL}/problemset/"


@dataclass(frozen=True)
class CSESProblemRef:
    task_id: str
    title: str
    topic_label: str
    topic_slug: str
    position_in_topic: int
    url: str


class _CSESIndexParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._in_h2 = False
        self._h2_parts: list[str] = []
        self._current_topic: str | None = None
        self._in_task_link = False
        self._current_href: str | None = None
        self._link_parts: list[str] = []
        self._topic_counts: dict[str, int] = {}
        self.items: list[CSESProblemRef] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = dict(attrs)
        if tag == "h2":
            self._in_h2 = True
            self._h2_parts = []
        elif tag == "a" and self._current_topic:
            href = attr_map.get("href") or ""
            if re.fullmatch(r"/problemset/task/\d+", href):
                self._in_task_link = True
                self._current_href = href
                self._link_parts = []

    def handle_endtag(self, tag: str) -> None:
        if tag == "h2" and self._in_h2:
            self._in_h2 = False
            topic = "".join(self._h2_parts).strip()
            self._current_topic = topic or None
        elif tag == "a" and self._in_task_link:
            self._in_task_link = False
            title = "".join(self._link_parts).strip()
            href = self._current_href or ""
            task_id = href.rsplit("/", 1)[-1]
            if self._current_topic and title and task_id.isdigit():
                pos = self._topic_counts.get(self._current_topic, 0) + 1
                self._topic_counts[self._current_topic] = pos
                self.items.append(
                    CSESProblemRef(
                        task_id=task_id,
                        title=title,
                        topic_label=self._current_topic,
                        topic_slug=resolve_topic_slug(self._current_topic),
                        position_in_topic=pos,
                        url=f"{CSES_BASE_URL}{href}",
                    )
                )

    def handle_data(self, data: str) -> None:
        if self._in_h2:
            self._h2_parts.append(data)
        elif self._in_task_link:
            self._link_parts.append(data)


def parse_cses_index(index_html: str) -> list[CSESProblemRef]:
    parser = _CSESIndexParser()
    parser.feed(index_html)
    return parser.items


def _clean_math_and_html(raw_html: str) -> str:
    text = raw_html
    text = re.sub(r"<span class=\"math[^\"]*\">(.*?)</span>", _replace_latex, text, flags=re.S)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.I)
    text = re.sub(r"</p>\s*<p[^>]*>", "\n\n", text, flags=re.I)
    text = re.sub(r"<li[^>]*>", "- ", text, flags=re.I)
    text = re.sub(r"</li>", "\n", text, flags=re.I)
    text = re.sub(r"<code[^>]*>(.*?)</code>", r"`\1`", text, flags=re.S | re.I)
    text = re.sub(r"<[^>]+>", "", text)
    text = html.unescape(text)
    lines = [line.rstrip() for line in text.splitlines()]
    collapsed = "\n".join(lines)
    collapsed = re.sub(r"\n{3,}", "\n\n", collapsed)
    return collapsed.strip()


def _replace_latex(match: re.Match[str]) -> str:
    expr = html.unescape(match.group(1)).strip()
    replacements = (
        (r"\le", "<="),
        (r"\leq", "<="),
        (r"\ge", ">="),
        (r"\geq", ">="),
        (r"\neq", "!="),
        (r"\rightarrow", "->"),
        (r"\to", "->"),
        (r"\cdot", "*"),
        (r"\times", "*"),
        (r"\dots", "..."),
        (r"\ldots", "..."),
        (r"\infty", "inf"),
    )
    for src, dst in replacements:
        expr = expr.replace(src, dst)
    expr = re.sub(r"\s+", " ", expr)
    return f"`{expr}`"


def parse_cses_problem_page(page_html: str, ref: CSESProblemRef) -> ScrapedDSAProblem | None:
    constraints: list[str] = []
    limits_match = re.search(
        r"<ul class=\"task-constraints\">(.*?)</ul>", page_html, flags=re.S
    )
    if limits_match:
        for li in re.findall(r"<li>(.*?)</li>", limits_match.group(1), flags=re.S):
            cleaned = _clean_math_and_html(li)
            if cleaned:
                constraints.append(cleaned)

    md_match = re.search(
        r"<div class=\"md\">(.*?)</div>\s*</div>\s*<div class=\"nav sidebar\">",
        page_html,
        flags=re.S,
    )
    if not md_match:
        md_match = re.search(r"<div class=\"md\">(.*?)</div>", page_html, flags=re.S)
    if not md_match:
        return None

    md_html = md_match.group(1)
    sections = re.split(r"<h1[^>]*>(.*?)</h1>", md_html, flags=re.S | re.I)
    description = _clean_math_and_html(sections[0]) if sections else ""
    if not description:
        return None

    input_format = "Standard input."
    output_format = "Standard output."
    example_html = ""

    for idx in range(1, len(sections) - 1, 2):
        heading = _clean_math_and_html(sections[idx]).lower()
        body = sections[idx + 1]
        if "input" in heading:
            input_format = _clean_math_and_html(body) or input_format
        elif "output" in heading:
            output_format = _clean_math_and_html(body) or output_format
        elif "constraint" in heading:
            for li in re.findall(r"<li>(.*?)</li>", body, flags=re.S):
                item = _clean_math_and_html(li)
                if item:
                    constraints.insert(0, item)
        elif "example" in heading:
            example_html += "\n" + body

    test_cases = _extract_example_test_cases(example_html)
    if not test_cases:
        return None

    difficulty = "Easy" if ref.position_in_topic <= 3 else "Medium"
    content = TaskContent(
        language="C++",
        fileName="solution.cpp",
        difficulty=difficulty,
        description=description,
        inputFormat=input_format,
        outputFormat=output_format,
        constraints=constraints,
        starterCode=DEFAULT_CPP_STARTER,
        testCases=test_cases,
    )
    return ScrapedDSAProblem(
        id=f"cses-{ref.task_id}",
        topic_slug=ref.topic_slug,
        topic_label=ref.topic_label,
        difficulty=difficulty,
        title=ref.title,
        source="cses",
        source_url=ref.url,
        tags=[ref.topic_slug],
        content=content,
    )


def _extract_example_test_cases(example_html: str) -> list[TestCaseItem]:
    pre_blocks = [
        html.unescape(block).replace("\r\n", "\n")
        for block in re.findall(r"<pre>(.*?)</pre>", example_html, flags=re.S)
    ]
    cases: list[TestCaseItem] = []
    for i in range(0, len(pre_blocks) - 1, 2):
        inp = pre_blocks[i].lstrip("\n")
        exp = pre_blocks[i + 1].lstrip("\n")
        if inp and not inp.endswith("\n"):
            inp += "\n"
        if exp and not exp.endswith("\n"):
            exp += "\n"
        cases.append(
            TestCaseItem(
                label=f"Sample {(i // 2) + 1}",
                input=inp,
                expected=exp,
                isPublic=True,
            )
        )
    return cases


def scrape_cses(
    *,
    topics: Iterable[str] = CORE_DSA_TOPICS,
    limit_per_topic: int = 4,
    delay_seconds: float = 1.0,
) -> list[ScrapedDSAProblem]:
    allowed_topics = set(topics)
    headers = {"User-Agent": "OffByOne-Educational-Scraper/1.0"}
    problems: list[ScrapedDSAProblem] = []

    with httpx.Client(headers=headers, timeout=20.0, follow_redirects=True) as client:
        index_resp = _get_with_retry(client, CSES_INDEX_URL)
        refs = parse_cses_index(index_resp.text)

        counts: dict[str, int] = {}
        selected: list[CSESProblemRef] = []
        for ref in refs:
            if ref.topic_label not in allowed_topics:
                continue
            current = counts.get(ref.topic_label, 0)
            if current >= limit_per_topic:
                continue
            counts[ref.topic_label] = current + 1
            selected.append(ref)

        for idx, ref in enumerate(selected):
            if idx > 0 and delay_seconds > 0:
                time.sleep(delay_seconds)
            try:
                resp = _get_with_retry(client, ref.url)
                parsed = parse_cses_problem_page(resp.text, ref)
                if parsed is not None:
                    problems.append(parsed)
                else:
                    logger.warning("Skipped %s (%s): missing statement or examples", ref.task_id, ref.title)
            except Exception as exc:
                logger.warning("Failed scraping %s (%s): %s", ref.task_id, ref.url, exc)

    return problems


def _get_with_retry(client: httpx.Client, url: str, retries: int = 2) -> httpx.Response:
    last_exc: Exception | None = None
    for attempt in range(retries + 1):
        try:
            resp = client.get(url)
            resp.raise_for_status()
            return resp
        except httpx.HTTPError as exc:
            last_exc = exc
            if attempt < retries:
                time.sleep(1.5 * (attempt + 1))
    assert last_exc is not None
    raise last_exc
