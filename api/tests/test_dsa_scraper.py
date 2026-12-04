from __future__ import annotations

import json
import sys
from pathlib import Path
from unittest.mock import MagicMock

import pytest

API_ROOT = Path(__file__).resolve().parents[1]
if str(API_ROOT) not in sys.path:
    sys.path.insert(0, str(API_ROOT))

from scripts.dsa_scraper.cses_scraper import (
    CSESProblemRef,
    parse_cses_index,
    parse_cses_problem_page,
)
from scripts.dsa_scraper.run import export_json_bank
from scripts.dsa_scraper.schema import DEFAULT_CPP_STARTER, TaskContent
from scripts.dsa_scraper.supabase_sync import upsert_problems_to_supabase

SAMPLE_INDEX_HTML = """
<html><body>
<h2>General</h2>
<a href="/problemset/list">List</a>
<h2>Introductory Problems</h2>
<ul>
  <li class="task"><a href="/problemset/task/1068">Weird Algorithm</a></li>
  <li class="task"><a href="/problemset/task/1083">Missing Number</a></li>
</ul>
<h2>Sorting and Searching</h2>
<ul>
  <li class="task"><a href="/problemset/task/1621">Distinct Numbers</a></li>
</ul>
</body></html>
"""

SAMPLE_TASK_HTML = """
<html><body>
<ul class="task-constraints">
<li><b>Time limit:</b> 1.00 s</li>
<li><b>Memory limit:</b> 512 MB</li>
</ul>
<div class="md"><p>Consider an algorithm that takes <span class="math math-inline">n</span>.</p>
<h1 id="input">Input</h1>
<p>The only input line contains an integer <span class="math math-inline">n</span>.</p>
<h1 id="output">Output</h1>
<p>Print a line with all values.</p>
<h1 id="constraints">Constraints</h1>
<ul>
<li><span class="math math-inline">1 \\le n \\le 10^6</span></li>
</ul>
<h1 id="example">Example</h1>
<p>Input:</p>
<pre>3
</pre>
<p>Output:</p>
<pre>3 10 5 16 8 4 2 1
</pre></div>
</div>
<div class="nav sidebar"></div>
</body></html>
"""


def test_parse_cses_index_extracts_topics_and_positions():
    items = parse_cses_index(SAMPLE_INDEX_HTML)
    assert len(items) == 3
    assert items[0].task_id == "1068"
    assert items[0].topic_slug == "introductory"
    assert items[0].position_in_topic == 1
    assert items[1].position_in_topic == 2
    assert items[2].topic_slug == "sorting-searching"
    assert items[2].position_in_topic == 1


def test_parse_cses_problem_page_extracts_fields_and_test_cases():
    ref = CSESProblemRef(
        task_id="1068",
        title="Weird Algorithm",
        topic_label="Introductory Problems",
        topic_slug="introductory",
        position_in_topic=1,
        url="https://cses.fi/problemset/task/1068",
    )
    problem = parse_cses_problem_page(SAMPLE_TASK_HTML, ref)
    assert problem is not None
    assert problem.id == "cses-1068"
    assert problem.difficulty == "Easy"
    assert "1 <= n <= 10^6" in problem.content.constraints[0]
    assert len(problem.content.testCases) == 1
    assert problem.content.testCases[0].input == "3\n"
    assert problem.content.testCases[0].expected == "3 10 5 16 8 4 2 1\n"
    assert problem.content.testCases[0].isPublic is True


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


def test_export_json_bank_and_mocked_supabase_upsert(tmp_path: Path):
    ref = CSESProblemRef(
        task_id="1068",
        title="Weird Algorithm",
        topic_label="Introductory Problems",
        topic_slug="introductory",
        position_in_topic=1,
        url="https://cses.fi/problemset/task/1068",
    )
    problem = parse_cses_problem_page(SAMPLE_TASK_HTML, ref)
    assert problem is not None

    master_path = export_json_bank([problem], tmp_path)
    assert master_path.is_file()
    assert (tmp_path / "by_topic" / "introductory.json").is_file()
    summary = json.loads((tmp_path / "summary.json").read_text(encoding="utf-8"))
    assert summary["total"] == 1
    assert summary["topics"]["introductory"] == 1

    mock_client = MagicMock()
    mock_client.table.return_value.upsert.return_value.execute.return_value.data = [
        {"id": "cses-1068"}
    ]
    count = upsert_problems_to_supabase([problem], table_name="problem_bank", client=mock_client)
    assert count == 1
    mock_client.table.assert_called_once_with("problem_bank")
