"""Tests for Execution-Verified Test Generation (Oracle Solution) with safe fallback."""

from __future__ import annotations

import asyncio
from unittest.mock import patch

from fastapi.testclient import TestClient

from main import app
from modules.authenticate.security import create_access_token
from modules.exercise.sandbox import SandboxResult
from services.exercise.oracle import (
    execute_cpp_oracle,
    normalize_oracle_stdout,
    verify_coding_test_cases_with_oracle,
)

client = TestClient(app)


def _auth_headers(user_id: str = "student-oracle") -> dict[str, str]:
    token = create_access_token(
        user_id=user_id,
        email=f"{user_id}@example.com",
        role="student",
        account_type="registered",
    )
    return {"Authorization": f"Bearer {token}"}


def test_oracle_compiles_once_and_overwrites_expected_output_with_real_stdout():
    commands_seen: list[list[str]] = []

    class _FakeSandbox:
        def run(self, command, *, stdin=b"", **_kwargs):
            commands_seen.append(list(command))
            if command[0] == "g++":
                return SandboxResult(
                    stdout="",
                    stderr="",
                    returncode=0,
                    duration_ms=40,
                    timed_out=False,
                    output_exceeded=False,
                    max_rss_mb=12.0,
                )
            a, b = map(int, stdin.decode("utf-8").split())
            return SandboxResult(
                stdout=f"{a + b}   \r\n\n",
                stderr="",
                returncode=0,
                duration_ms=5,
                timed_out=False,
                output_exceeded=False,
                max_rss_mb=2.0,
            )

    raw_cases = [
        {"label": "Sample 1", "input": "2 3\n", "expectedOutput": "999", "isPublic": True},
        {"label": "Hidden 1", "input": "10 25\n", "expectedOutput": "WRONG", "isPublic": False},
        {"label": "Hidden 2", "input": "-4 9\n", "expectedOutput": "0", "isPublic": False},
    ]

    result = execute_cpp_oracle(
        "#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b;}\n",
        raw_cases,
        sandbox=_FakeSandbox(),
    )

    assert result.verified is True
    assert result.used_fallback is False
    assert result.error_summary is None

    compile_calls = [cmd for cmd in commands_seen if cmd[0] == "g++"]
    exec_calls = [cmd for cmd in commands_seen if cmd == ["/b/a"]]
    assert len(compile_calls) == 1
    assert "-Werror=vla" in compile_calls[0]
    assert len(exec_calls) == 3

    assert [tc["expectedOutput"] for tc in result.test_cases] == ["5", "35", "5"]
    assert raw_cases[0]["expectedOutput"] == "999"


def test_oracle_fallback_preserves_llm_expected_output_on_compile_or_runtime_failure():
    class _BrokenSandbox:
        def run(self, command, **_kwargs):
            if command[0] == "g++":
                return SandboxResult(
                    stdout="",
                    stderr="main.cpp:1:10: error: expected ';' before '}' token",
                    returncode=1,
                    duration_ms=15,
                    timed_out=False,
                    output_exceeded=False,
                    max_rss_mb=8.0,
                )
            return SandboxResult(
                stdout="",
                stderr="Segmentation fault",
                returncode=-11,
                duration_ms=5,
                timed_out=False,
                output_exceeded=False,
                max_rss_mb=2.0,
            )

    raw_cases = [
        {"label": "Sample 1", "input": "1 2\n", "expectedOutput": "3", "isPublic": True},
        {"label": "Hidden 1", "input": "4 5\n", "expectedOutput": "9", "isPublic": False},
    ]

    retry_calls: list[str] = []

    async def _failing_retry(err: str) -> str:
        retry_calls.append(err)
        return "int main() { broken syntax }"

    res = asyncio.run(
        verify_coding_test_cases_with_oracle(
            "int main() { broken }",
            raw_cases,
            retry_fix_fn=_failing_retry,
            sandbox=_BrokenSandbox(),
            node_id="node-broken",
        )
    )

    assert len(retry_calls) == 1
    assert "Compilation Error" in retry_calls[0]
    assert res.verified is False
    assert res.used_fallback is True
    assert [tc["expectedOutput"] for tc in res.test_cases] == ["3", "9"]


def test_oracle_succeeds_after_single_llm_retry():
    attempt = {"count": 0}

    class _FlakyThenGoodSandbox:
        def run(self, command, *, stdin=b"", **_kwargs):
            if command[0] == "g++":
                attempt["count"] += 1
                if attempt["count"] == 1:
                    return SandboxResult(
                        stdout="",
                        stderr="error: ISO C++ forbids variable length array [-Werror=vla]",
                        returncode=1,
                        duration_ms=10,
                        timed_out=False,
                        output_exceeded=False,
                        max_rss_mb=8.0,
                    )
                return SandboxResult(
                    stdout="",
                    stderr="",
                    returncode=0,
                    duration_ms=15,
                    timed_out=False,
                    output_exceeded=False,
                    max_rss_mb=10.0,
                )
            return SandboxResult(
                stdout=f"{int(stdin.decode().strip()) * 2}\n",
                stderr="",
                returncode=0,
                duration_ms=3,
                timed_out=False,
                output_exceeded=False,
                max_rss_mb=1.5,
            )

    raw_cases = [
        {"label": "Sample 1", "input": "7\n", "expectedOutput": "WRONG", "isPublic": True},
    ]

    async def _good_retry(_err: str) -> str:
        return "#include <iostream>\nint main(){int x;std::cin>>x;std::cout<<x*2;}\n"

    res = asyncio.run(
        verify_coding_test_cases_with_oracle(
            "int main(){int n; int a[n];}",
            raw_cases,
            retry_fix_fn=_good_retry,
            sandbox=_FlakyThenGoodSandbox(),
            node_id="node-retry",
        )
    )

    assert res.verified is True
    assert res.used_fallback is False
    assert res.test_cases[0]["expectedOutput"] == "14"


def test_student_endpoints_never_expose_reference_solution():
    coding_task = {
        "id": "grp1_n1-task-3",
        "node_id": "grp1_n1",
        "task_type": "coding",
        "title": "Sum Pair",
        "description": "Compute sum",
        "sequence_order": 3,
        "content": {
            "language": "C++",
            "problemStatement": "Add two numbers.",
            "starterCode": "#include <iostream>\nint main(){ // TODO\nreturn 0; }",
            "reference_solution": "SECRET_SNAKE_ORACLE_CODE",
            "referenceSolution": "SECRET_CAMEL_ORACLE_CODE",
            "testCases": [
                {"label": "Sample 1", "input": "2 3", "expectedOutput": "5", "isPublic": True},
                {"label": "Hidden 1", "input": "8 9", "expectedOutput": "17", "isPublic": False},
            ],
        },
    }
    node_row = {
        "id": "grp1_n1",
        "group_id": "grp-1",
        "short_code": "01",
        "label": "Basics",
        "description": "Intro",
        "prerequisites": [],
    }
    group_row = {"id": "grp-1", "user_id": "student-oracle"}

    with (
        patch("modules.lecture.roadmap.DatabaseService.get_task_by_id", return_value=coding_task),
        patch("modules.lecture.roadmap.DatabaseService.get_tasks_by_node_id", return_value=[coding_task]),
        patch("modules.lecture.roadmap.DatabaseService.get_roadmap_node_by_id", return_value=node_row),
        patch("modules.lecture.roadmap.DatabaseService.get_group_by_id", return_value=group_row),
        patch("modules.lecture.roadmap.DatabaseService.get_user_progress", return_value={"completed_tasks": {}}),
    ):
        task_resp = client.get("/api/tasks/grp1_n1-task-3", headers=_auth_headers())
        assert task_resp.status_code == 200
        task_text = task_resp.text
        assert "reference_solution" not in task_text
        assert "referenceSolution" not in task_text
        assert "SECRET_SNAKE_ORACLE_CODE" not in task_text
        assert "SECRET_CAMEL_ORACLE_CODE" not in task_text

        node_resp = client.get("/api/roadmap/nodes/grp1_n1", headers=_auth_headers())
        assert node_resp.status_code == 200
        node_text = node_resp.text
        assert "reference_solution" not in node_text
        assert "referenceSolution" not in node_text
        assert "SECRET_SNAKE_ORACLE_CODE" not in node_text
        assert "SECRET_CAMEL_ORACLE_CODE" not in node_text


def test_normalize_oracle_stdout_strips_trailing_spaces_and_blank_lines():
    assert normalize_oracle_stdout("1 2 3   \r\n4 5  \r\n\r\n") == "1 2 3\n4 5"
    assert normalize_oracle_stdout("   \n\t\r\n") == ""
