from __future__ import annotations

import json
import sys
from pathlib import Path
from unittest.mock import MagicMock

import pytest

API_ROOT = Path(__file__).resolve().parents[1]
if str(API_ROOT) not in sys.path:
    sys.path.insert(0, str(API_ROOT))

from modules.exercise.evaluate import extract_test_cases  # noqa: E402
from scripts.dsa_scraper.aoj_scraper import (  # noqa: E402
    AOJProblemRef,
    build_problem_from_api_payloads,
    is_pure_cpp_code,
    parse_aoj_description_html,
    rank_solution_candidates,
    score_solution_source,
    select_diverse_problems,
    select_hidden_headers,
)
from scripts.dsa_scraper.run import export_json_bank  # noqa: E402
from scripts.dsa_scraper.schema import DEFAULT_CPP_STARTER, TaskContent  # noqa: E402
from scripts.dsa_scraper.supabase_sync import (  # noqa: E402
    delete_problems_by_source,
    upsert_problems_to_supabase,
)

SAMPLE_COURSE_PAYLOAD = {
    "course": {
        "id": 2,
        "shortName": "ITP1",
        "type": "lesson",
        "topics": [
            {
                "id": 1,
                "serial": 1,
                "shortName": "ITP1_1",
                "name": "Getting Started",
                "problems": [
                    {"id": "ITP1_1_A", "available": 1, "name": "Hello World"},
                    {"id": "ITP1_1_D", "available": 1, "name": "Watch"},
                ],
            },
            {
                "id": 11,
                "serial": 11,
                "shortName": "ITP1_11",
                "name": "Structure and Class",
                "problems": [
                    {"id": "ITP1_11_A", "available": 1, "name": "Dice I"},
                ],
            },
        ],
    }
}

ALDS1_STYLE_HTML = """
<!-- comment ignored -->
<H1>Doubly Linked List</H1>
<p>Your task is to implement a double linked list.</p>
<H2>Input</H2>
<p>The input gives <i>n</i> operations.</p>
<H2>Output</H2>
<p>Print all elements separated by spaces.</p>
<H2>Constraints</H2>
<ul>
  <li>1 &le; <i>n</i> &le; 2,000,000</li>
  <li>0 &le; key &le; 10<sup>9</sup></li>
</ul>
<H2>Sample Input 1</H2>
<pre>
2
insert 5
insert 2
</pre>
<H2>Sample Output 1</H2>
<pre>
2 5
</pre>
"""

ITP2_STYLE_HTML = """
<h1>List</h1>
<p>Maintain a dynamic list $L$ with a cursor.</p>
<h2>Input</h2>
<p>The first line contains $q$.</p>
<h2>Output</h2>
<p>Print all elements in order.</p>
<h2>Constraints</h2>
<ul>
  <li>$1 \\leq q \\leq 500,000$</li>
</ul>
<h2>Sample Input 1</h2>
<pre>
3
0 1
0 2
2
</pre>
<h2>Sample Output 1</h2>
<pre>
1
</pre>
"""


def test_select_diverse_problems_picks_curated_and_diverse_topics():
    refs = select_diverse_problems(SAMPLE_COURSE_PAYLOAD, limit_per_course=2)
    ids = [r.problem_id for r in refs]
    assert ids == ["ITP1_11_A", "ITP1_1_D"]
    assert refs[0].web_url == "https://onlinejudge.u-aizu.ac.jp/courses/lesson/2/ITP1/11/ITP1_11_A"


def test_parse_aoj_description_html_handles_uppercase_and_fallback_samples():
    parsed_alds = parse_aoj_description_html(ALDS1_STYLE_HTML)
    assert "implement a double linked list" in parsed_alds["description"]
    assert "comment ignored" not in parsed_alds["description"]
    assert "1 <= n <= 2,000,000" in parsed_alds["constraints"][0]
    assert "10^9" in parsed_alds["constraints"][1]
    assert parsed_alds["fallbackSamples"] == [("2\ninsert 5\ninsert 2\n", "2 5\n")]

    parsed_itp2 = parse_aoj_description_html(ITP2_STYLE_HTML)
    assert "dynamic list $L$" in parsed_itp2["description"]
    assert parsed_itp2["fallbackSamples"] == [("3\n0 1\n0 2\n2\n", "1\n")]


def test_select_hidden_headers_filters_oversized_and_picks_evenly():
    headers = [
        {"serial": 1, "inputSize": 20, "outputSize": 10},
        {"serial": 2, "inputSize": 200, "outputSize": 50},
        {"serial": 3, "inputSize": 2000, "outputSize": 500},
        {"serial": 4, "inputSize": 20000, "outputSize": 5000},
        {"serial": 5, "inputSize": 22_000_000, "outputSize": 100},
    ]
    picked = select_hidden_headers(headers, max_hidden=3, max_tc_bytes=65536)
    serials = [h["serial"] for h in picked]
    assert 5 not in serials
    assert len(serials) == 3
    assert serials[0] == 1 and serials[-1] == 4


def test_rank_solution_candidates_filters_private_and_prefers_modern_cpp():
    sols = [
        {"judgeId": 1, "policy": "private", "language": "C++17", "codeSize": 300, "cpuTime": 0},
        {"judgeId": 2, "policy": "public", "language": "C", "codeSize": 250, "cpuTime": 0},
        {"judgeId": 3, "policy": "public", "language": "C++", "codeSize": 500, "cpuTime": 10},
        {"judgeId": 4, "policy": "public", "language": "C++17", "codeSize": 400, "cpuTime": 0},
    ]
    ranked = rank_solution_candidates(sols)
    assert [s["judgeId"] for s in ranked] == [4, 3]


def test_is_pure_cpp_code_and_score_solution_source():
    c_style = {
        "language": "C++17",
        "sourceCode": "#include <stdio.h>\nint main(){int x; scanf(\"%d\", &x); printf(\"%d\", x);}",
    }
    pure_cpp = {
        "language": "C++17",
        "sourceCode": "#include <iostream>\n#include <vector>\nint main(){int x; std::cin >> x; std::cout << x << '\\n';}",
    }
    assert is_pure_cpp_code(c_style["sourceCode"]) is False
    assert is_pure_cpp_code(pure_cpp["sourceCode"]) is True
    assert score_solution_source(pure_cpp) < score_solution_source(c_style)


def test_build_problem_and_judge_extract_test_cases_compatibility():
    ref = AOJProblemRef(
        problem_id="ALDS1_3_C",
        title="Doubly Linked List",
        course_id=1,
        course_code="ALDS1",
        course_type="lesson",
        topic_short_name="ALDS1_3",
        topic_name="Elementary data structures",
        topic_serial=3,
    )
    problem = build_problem_from_api_payloads(
        ref,
        desc_payload={
            "html": ALDS1_STYLE_HTML,
            "time_limit": 1,
            "memory_limit": 131072,
            "solvedUser": 9089,
            "successRate": 24.25,
        },
        sample_cases_raw=[{"in": "2\ninsert 5\ninsert 2\n", "out": "2 5\n"}],
        hidden_cases_raw=[
            {"in": "2\ninsert 5\ninsert 2\n", "out": "2 5\n"},
            {"in": "3\ninsert 1\ninsert 2\ndeleteFirst\n", "out": "1\n"},
        ],
        solution_review={
            "judgeId": 4242,
            "userId": "demo",
            "language": "C++17",
            "cpuTime": 10,
            "memory": 3200,
            "sourceCode": "#include <iostream>\nint main(){return 0;}\n",
        },
    )
    assert problem is not None
    assert problem.id == "aoj-ALDS1_3_C"
    assert problem.course_code == "ALDS1"
    assert problem.difficulty == "Hard"
    assert problem.solution_language == "C++17"
    assert "return 0;" in (problem.solution_code or "")

    row = problem.to_db_row()
    public_cases = extract_test_cases(row["content"], public_only=True)
    all_cases = extract_test_cases(row["content"], public_only=False)
    assert len(public_cases) == 1
    assert len(all_cases) == 2
    assert all_cases[1].is_public is False


def test_starter_code_rejects_vla_and_missing_todo():
    with pytest.raises(ValueError):
        TaskContent(
            description="Test",
            inputFormat="In",
            outputFormat="Out",
            starterCode="#include <iostream>\nint main() { int n; int arr[n]; // TODO\nreturn 0; }",
            testCases=[{"label": "Sample 1", "input": "1\n", "expected": "1\n"}],
        )
    with pytest.raises(ValueError):
        TaskContent(
            description="Test",
            inputFormat="In",
            outputFormat="Out",
            starterCode="#include <iostream>\nint main() { return 0; }",
            testCases=[{"label": "Sample 1", "input": "1\n", "expected": "1\n"}],
        )
    valid = TaskContent(
        description="Test",
        inputFormat="In",
        outputFormat="Out",
        starterCode=DEFAULT_CPP_STARTER,
        testCases=[{"label": "Sample 1", "input": "1\n", "expected": "1\n"}],
    )
    assert "// TODO" in valid.starterCode


def test_export_json_bank_and_mocked_supabase_sync(tmp_path: Path):
    by_topic = tmp_path / "by_topic"
    by_topic.mkdir(parents=True)
    stale_file = by_topic / "introductory.json"
    stale_file.write_text("[]", encoding="utf-8")

    ref = AOJProblemRef(
        problem_id="ITP2_1_C",
        title="List",
        course_id=8,
        course_code="ITP2",
        course_type="lesson",
        topic_short_name="ITP2_1",
        topic_name="Dynamic Arrays and Lists",
        topic_serial=1,
    )
    problem = build_problem_from_api_payloads(
        ref,
        desc_payload={"html": ITP2_STYLE_HTML, "successRate": 55.0},
        sample_cases_raw=[],
        hidden_cases_raw=[{"in": "1\n0 9\n", "out": "9\n"}],
        solution_review=None,
    )
    assert problem is not None

    master_path = export_json_bank([problem], tmp_path)
    assert master_path.is_file()
    assert not stale_file.exists()
    assert (by_topic / "stl-containers.json").is_file()

    summary = json.loads((tmp_path / "summary.json").read_text(encoding="utf-8"))
    assert summary["source"] == "aoj"
    assert summary["total"] == 1
    assert summary["with_hidden_tests"] == 1
    assert summary["courses"]["ITP2"] == 1

    mock_client = MagicMock()
    mock_client.table.return_value.delete.return_value.eq.return_value.execute.return_value.data = [
        {"id": "cses-1068"}
    ]
    deleted = delete_problems_by_source("cses", client=mock_client)
    assert deleted == 1

    mock_client.table.return_value.upsert.return_value.execute.return_value.data = [
        {"id": "aoj-ITP2_1_C"}
    ]
    count = upsert_problems_to_supabase([problem], table_name="problem_bank", client=mock_client)
    assert count == 1
