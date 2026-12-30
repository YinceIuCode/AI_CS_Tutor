from __future__ import annotations

import os
import shutil
from pathlib import Path

import pytest

from modules.common.response import Verdict
from modules.exercise.evaluate import Judge, TestCase
from modules.exercise.sandbox import (
    Sandbox,
    _build_windows_env,
    _resolve_windows_executable,
    _rewrite_paths,
)


def test_windows_path_rewriting_appends_exe_and_normalizes_separators(tmp_path):
    workdir = tmp_path / "work"
    bin_dir = tmp_path / "bin"
    cmd = ["g++", "-std=c++17", "-O2", "-fmax-errors=10", "/w/main.cpp", "-o", "/b/a"]

    rewritten = _rewrite_paths(cmd, workdir, bin_dir, is_windows=True)

    assert rewritten[4] == str(workdir / "main.cpp")
    assert rewritten[6] == str(bin_dir / "a.exe")

    run_cmd = _rewrite_paths(["/b/a"], workdir, bin_dir, is_windows=True)
    assert run_cmd == [str(bin_dir / "a.exe")]


def test_windows_env_preserves_path_and_prepends_compiler_bin_dir(monkeypatch):
    monkeypatch.setenv("PATH", r"C:\Windows\System32")
    monkeypatch.setenv("SystemRoot", r"C:\Windows")

    env = _build_windows_env([r"C:\Strawberry\c\bin"])

    assert env["SystemRoot"] == r"C:\Windows"
    assert env["PATH"].startswith(r"C:\Strawberry\c\bin" + os.pathsep)
    assert r"C:\Windows\System32" in env["PATH"]


def test_resolve_windows_executable_uses_shutil_which(monkeypatch):
    monkeypatch.setattr(
        shutil,
        "which",
        lambda name: r"C:\Strawberry\c\bin\g++.exe" if name == "g++" else None,
    )
    assert _resolve_windows_executable("g++") == r"C:\Strawberry\c\bin\g++.exe"


@pytest.mark.skipif(shutil.which("g++") is None, reason="g++ not installed on host")
def test_process_backend_compiles_and_executes_cpp17_end_to_end():
    cpp17_source = (
        "#include <iostream>\n"
        "#include <utility>\n"
        "int main() {\n"
        "    int x, y;\n"
        "    if (!(std::cin >> x >> y)) return 0;\n"
        "    auto [a, b] = std::pair<int, int>{x, y};\n"
        "    std::cout << (a + b) << '\\n';\n"
        "    return 0;\n"
        "}\n"
    )
    cases = [
        TestCase(index=1, label="Sample 1", input="3 4\n", expected="7\n", is_public=True),
        TestCase(index=2, label="Sample 2", input="10 25\n", expected="35\n", is_public=True),
    ]

    judge = Judge(sandbox=Sandbox(backend="process"))
    ac_result = judge.evaluate(cpp17_source, "C++", cases)
    assert ac_result.verdict is Verdict.AC
    assert ac_result.passed_count == 2
    assert ac_result.total_count == 2

    wa_cases = [
        TestCase(index=1, label="Sample 1", input="3 4\n", expected="99\n", is_public=True),
    ]
    wa_result = judge.evaluate(cpp17_source, "C++", wa_cases)
    assert wa_result.verdict is Verdict.WA
    assert wa_result.passed_count == 0
