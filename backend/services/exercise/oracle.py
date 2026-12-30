"""Execution-verified (Oracle) test output generation for C++17 coding problems."""

from __future__ import annotations

import asyncio
import logging
import shutil
import tempfile
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from modules.common.config import settings
from modules.exercise.sandbox import Sandbox

logger = logging.getLogger(__name__)

_CPP_COMPILE_CMD = [
    "g++",
    "-std=c++17",
    "-O2",
    "-Werror=vla",
    "-fmax-errors=10",
    "/w/main.cpp",
    "-o",
    "/b/a",
]


@dataclass(frozen=True)
class OracleResult:
    verified: bool
    test_cases: list[dict[str, Any]]
    error_summary: str | None = None
    used_fallback: bool = False


def normalize_oracle_stdout(stdout: str) -> str:
    if not stdout:
        return ""
    lines = [line.rstrip() for line in stdout.replace("\r\n", "\n").splitlines()]
    while lines and not lines[-1]:
        lines.pop()
    return "\n".join(lines).strip()


def _create_oracle_workdir() -> Path:
    settings.api_judge_temp_dir.mkdir(parents=True, exist_ok=True)
    try:
        settings.api_judge_temp_dir.chmod(0o700)
    except OSError:
        pass
    workdir = Path(tempfile.mkdtemp(prefix="oracle-", dir=settings.api_judge_temp_dir))
    try:
        workdir.chmod(0o755)
    except OSError:
        pass
    return workdir


def execute_cpp_oracle(
    reference_solution: str,
    test_cases: list[dict[str, Any]],
    *,
    sandbox: Sandbox | None = None,
) -> OracleResult:
    original_cases = [dict(tc) for tc in test_cases if isinstance(tc, dict)]
    if not original_cases:
        return OracleResult(
            verified=False,
            test_cases=original_cases,
            error_summary="No test cases provided.",
            used_fallback=True,
        )

    source = str(reference_solution or "").strip()
    if not source:
        return OracleResult(
            verified=False,
            test_cases=original_cases,
            error_summary="Missing reference_solution.",
            used_fallback=True,
        )
    if "\x00" in source or len(source.encode("utf-8")) > settings.api_judge_max_source_bytes:
        return OracleResult(
            verified=False,
            test_cases=original_cases,
            error_summary="Invalid reference_solution size or NUL byte.",
            used_fallback=True,
        )

    runner = sandbox or Sandbox()
    workdir: Path | None = None
    try:
        workdir = _create_oracle_workdir()
        (workdir / "main.cpp").write_text(source, encoding="utf-8")
        bin_dir = workdir / "bin"
        bin_dir.mkdir(mode=0o755, exist_ok=True)

        compile_res = runner.run(
            list(_CPP_COMPILE_CMD),
            workdir=workdir,
            timeout=settings.api_judge_compile_time_limit,
            memory_mb=settings.api_judge_compile_memory,
            writable_dir=bin_dir,
            pids=settings.api_judge_pids,
        )
        if compile_res.timed_out:
            return OracleResult(
                verified=False,
                test_cases=original_cases,
                error_summary="Compilation timed out.",
                used_fallback=True,
            )
        if compile_res.output_exceeded or compile_res.returncode != 0:
            detail = (compile_res.stderr or "").strip()[:400] or "Compilation failed."
            return OracleResult(
                verified=False,
                test_cases=original_cases,
                error_summary=f"Compilation Error: {detail}",
                used_fallback=True,
            )

        verified_cases: list[dict[str, Any]] = []
        for idx, tc in enumerate(original_cases, start=1):
            label = str(tc.get("label") or f"Test #{idx}")
            raw_input = str(tc.get("input") or "")
            run_res = runner.run(
                ["/b/a"],
                workdir=workdir,
                stdin=raw_input.encode("utf-8"),
                timeout=settings.api_judge_time_limit,
                memory_mb=settings.api_judge_memory,
                pids=settings.api_judge_pids,
            )
            if run_res.timed_out:
                return OracleResult(
                    verified=False,
                    test_cases=original_cases,
                    error_summary=f"TLE on {label}.",
                    used_fallback=True,
                )
            if run_res.output_exceeded:
                return OracleResult(
                    verified=False,
                    test_cases=original_cases,
                    error_summary=f"Output limit exceeded on {label}.",
                    used_fallback=True,
                )
            if run_res.returncode != 0:
                err_msg = (run_res.stderr or "").strip()[:300]
                suffix = f" ({err_msg})" if err_msg else ""
                return OracleResult(
                    verified=False,
                    test_cases=original_cases,
                    error_summary=f"Runtime Error (exit {run_res.returncode}) on {label}{suffix}.",
                    used_fallback=True,
                )

            normalized_out = normalize_oracle_stdout(run_res.stdout or "")
            if not normalized_out:
                return OracleResult(
                    verified=False,
                    test_cases=original_cases,
                    error_summary=f"Empty stdout on {label}.",
                    used_fallback=True,
                )

            updated = dict(tc)
            updated["expectedOutput"] = normalized_out
            if "expected_output" in updated:
                updated["expected_output"] = normalized_out
            if "expected" in updated:
                updated["expected"] = normalized_out
            verified_cases.append(updated)

        return OracleResult(
            verified=True,
            test_cases=verified_cases,
            error_summary=None,
            used_fallback=False,
        )
    except Exception as exc:
        return OracleResult(
            verified=False,
            test_cases=original_cases,
            error_summary=f"Oracle sandbox execution failed: {exc}",
            used_fallback=True,
        )
    finally:
        if workdir is not None:
            shutil.rmtree(workdir, ignore_errors=True)


async def verify_coding_test_cases_with_oracle(
    reference_solution: str,
    test_cases: list[dict[str, Any]],
    *,
    retry_fix_fn: Callable[[str], Awaitable[str | None]] | None = None,
    sandbox: Sandbox | None = None,
    node_id: str = "",
) -> OracleResult:
    first = await asyncio.to_thread(
        execute_cpp_oracle,
        reference_solution,
        test_cases,
        sandbox=sandbox,
    )
    if first.verified:
        return first

    logger.warning(
        "[oracle] First execution failed for node=%s: %s",
        node_id or "unknown",
        first.error_summary,
    )

    if retry_fix_fn is not None:
        try:
            repaired_code = await retry_fix_fn(first.error_summary or "Unknown oracle error.")
        except Exception as exc:
            logger.warning(
                "[oracle] LLM repair call failed for node=%s: %s",
                node_id or "unknown",
                exc,
            )
            repaired_code = None

        if repaired_code and repaired_code.strip():
            second = await asyncio.to_thread(
                execute_cpp_oracle,
                repaired_code,
                test_cases,
                sandbox=sandbox,
            )
            if second.verified:
                logger.info(
                    "[oracle] Verified %d test cases after 1 retry for node=%s",
                    len(second.test_cases),
                    node_id or "unknown",
                )
                return second
            logger.warning(
                "[oracle] Retry failed for node=%s (%s); falling back to LLM expectedOutput.",
                node_id or "unknown",
                second.error_summary,
            )
            return OracleResult(
                verified=False,
                test_cases=first.test_cases,
                error_summary=second.error_summary,
                used_fallback=True,
            )

    logger.warning(
        "[oracle] Falling back to LLM expectedOutput for node=%s (%s).",
        node_id or "unknown",
        first.error_summary,
    )
    return first
