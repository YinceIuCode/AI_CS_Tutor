from pathlib import Path

import pytest

from modules.common.config import settings
from modules.common.error import NoSubmission, NoTestFound, UnsupportedLanguage
from modules.common.response import Verdict
from modules.exercise.evaluate import (
    Judge,
    TestCase,
    extract_test_cases,
    normalize_language,
    outputs_match,
)
from modules.exercise.sandbox import Sandbox, SandboxResult


@pytest.fixture(autouse=True)
def _judge_settings(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(settings, "api_judge_backend", "process")
    monkeypatch.setattr(settings, "api_judge_temp_dir", tmp_path / "judge")
    monkeypatch.setattr(settings, "api_judge_time_limit", 1.0)
    monkeypatch.setattr(settings, "api_judge_compile_time_limit", 10.0)
    monkeypatch.setattr(settings, "api_judge_memory", 256)
    monkeypatch.setattr(settings, "api_judge_compile_memory", 512)
    monkeypatch.setattr(settings, "api_judge_max_output", 1024)
    monkeypatch.setattr(settings, "api_judge_output_comparison", "tokens")
    yield


def _judge() -> Judge:
    return Judge(Sandbox("process"))


def test_python_ac_and_wa_aggregation():
    source = "a, b = map(int, input().split())\nprint(a + b)\n"
    result = _judge().evaluate(
        source,
        "python",
        [
            TestCase(1, "sum 1", "2 3\n", "5\n"),
            TestCase(2, "sum 2", "10 20\n", "30\n"),
        ],
    )
    assert result.verdict is Verdict.AC
    assert result.passed_count == 2
    assert result.total_count == 2

    wrong = _judge().evaluate(
        source,
        "python",
        [TestCase(1, "sum", "2 3\n", "6\n")],
    )
    assert wrong.verdict is Verdict.WA
    assert wrong.passed_count == 0


def test_cpp_compilation_error_and_ac():
    broken = "int main( { return 0; }"
    result = _judge().evaluate(broken, "cpp", [TestCase(1, "x", "", "")])
    assert result.verdict is Verdict.CE
    assert "error" in result.message.lower()

    good = (
        "#include <iostream>\n"
        "int main(){long long a,b;std::cin>>a>>b;std::cout<<a+b<<'\\n';}\n"
    )
    result = _judge().evaluate(good, "cpp", [TestCase(1, "sum", "4 5\n", "9\n")])
    assert result.verdict is Verdict.AC


def test_time_limit_exceeded(monkeypatch):
    monkeypatch.setattr(settings, "api_judge_time_limit", 0.3)
    result = _judge().evaluate(
        "while True:\n    pass\n",
        "python",
        [TestCase(1, "loop", "", "")],
    )
    assert result.verdict is Verdict.TLE


def test_output_comparison_modes():
    assert outputs_match("1  2\n", "1 2", "tokens")
    assert not outputs_match("1 2", "1 3", "tokens")
    assert outputs_match("a  \nb\n", "a\nb", "trimmed_lines")
    assert not outputs_match("a\n", "a", "exact")
    assert outputs_match("a\n", "a\n", "exact")


def test_extract_test_cases_filters_hidden_and_supports_examples():
    content = {
        "testCases": [
            {"input": "1", "expected": "1", "isPublic": True, "label": "public"},
            {"input": "2", "expected": "2", "isPublic": False, "label": "hidden"},
        ]
    }
    public = extract_test_cases(content, public_only=True)
    assert [case.label for case in public] == ["public"]

    all_cases = extract_test_cases(content, public_only=False)
    assert [case.label for case in all_cases] == ["public", "hidden"]

    examples = {
        "problem": {
            "examples": [
                {"input": "a", "output": "b"},
                {"input": "c", "output": "d"},
            ]
        }
    }
    example_cases = extract_test_cases(examples, public_only=True)
    assert [case.expected for case in example_cases] == ["b", "d"]


def test_language_normalization_and_validation():
    assert normalize_language("C++") == "cpp"
    assert normalize_language("cpp") == "cpp"
    assert normalize_language("Python3") == "python"
    with pytest.raises(UnsupportedLanguage):
        normalize_language("rust")

    with pytest.raises(NoSubmission):
        _judge().evaluate("   ", "python", [TestCase(1, "x", "", "")])
    with pytest.raises(NoTestFound):
        _judge().evaluate("print(1)", "python", [])


def test_memory_limit_classification():
    verdict, _ = Judge._classify(
        SandboxResult(
            returncode=-9,
            stdout="",
            stderr="std::bad_alloc",
            timed_out=False,
            output_exceeded=False,
            duration_ms=1,
            max_rss_mb=1.0,
        ),
        "",
    )
    assert verdict is Verdict.MLE

    verdict, _ = Judge._classify(
        SandboxResult(
            returncode=1,
            stdout="",
            stderr="segmentation fault",
            timed_out=False,
            output_exceeded=False,
            duration_ms=1,
            max_rss_mb=1.0,
        ),
        "",
    )
    assert verdict is Verdict.RE


def test_judge_rejects_oversized_source(monkeypatch):
    monkeypatch.setattr(settings, "api_judge_max_source_bytes", 10)
    with pytest.raises(NoSubmission):
        _judge().evaluate(
            "print('this is too long')", "python", [TestCase(1, "x", "", "")]
        )


def test_cpu_affinity_prefix_limits_to_configured_cores(monkeypatch):
    from modules.exercise import sandbox as sandbox_module

    monkeypatch.setattr(
        sandbox_module.shutil, "which", lambda _name: "/usr/bin/taskset"
    )
    monkeypatch.setattr(
        sandbox_module.os, "sched_getaffinity", lambda _pid: {0, 1, 2, 3}
    )
    monkeypatch.setattr(settings, "api_judge_cpus", 1.0)

    assert sandbox_module._cpu_affinity_prefix() == ["taskset", "-c", "0"]

    monkeypatch.setattr(settings, "api_judge_cpus", 2.0)
    assert sandbox_module._cpu_affinity_prefix() == ["taskset", "-c", "0,1"]


def test_cpu_affinity_prefix_is_optional(monkeypatch):
    from modules.exercise import sandbox as sandbox_module

    monkeypatch.setattr(sandbox_module.shutil, "which", lambda _name: None)
    assert sandbox_module._cpu_affinity_prefix() == []

    monkeypatch.setattr(
        sandbox_module.shutil, "which", lambda _name: "/usr/bin/taskset"
    )
    monkeypatch.setattr(sandbox_module.os, "sched_getaffinity", lambda _pid: set())
    assert sandbox_module._cpu_affinity_prefix() == []
