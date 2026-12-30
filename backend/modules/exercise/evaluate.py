"""Code judge engine and HTTP endpoints.

The engine compiles a submission once and executes every test case inside the
:mod:`modules.exercise.sandbox` boundary.  Hidden test cases are never sent to
the sandbox and their input/expected/actual values are masked in API responses.
"""

from __future__ import annotations

import json
import logging
import shutil
import tempfile
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from modules.authenticate.deps import get_current_user
from modules.common.config import settings
from modules.exercise.complexity import estimate_cpp_complexity
from modules.common.error import (
    CodeJudgeError,
    NoCodeJudge,
    NoSandbox,
    NoSubmission,
    NoTestFound,
    UnsupportedLanguage,
)
from modules.common.request import ExerciseRunRequest, ExerciseSubmissionRequest
from modules.common.response import (
    CodeJudgeResponse,
    Verdict,
    error_response,
    success_response,
)
from modules.exercise.sandbox import Sandbox, SandboxResult
from services.database import DatabaseError, DatabaseService
from services.exercise.constraints import validate_cpp_constraints
from services.exercise.problems import (
    ProblemVersionNotFoundError,
    list_task_problems_for_client,
    resolve_problem_content,
    sanitize_problem_content,
)
from services.gamification import evaluate_task_completion_rewards

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/exercise", tags=["Exercise"])

_EXT = {"python": "py", "c": "c", "cpp": "cpp"}
_LANGUAGE_ALIASES = {
    "python": "python",
    "python3": "python",
    "py": "python",
    "c": "c",
    "cpp": "cpp",
    "c++": "cpp",
    "cxx": "cpp",
    "cc": "cpp",
}
_VERDICT_RANK = {
    Verdict.AC: 0,
    Verdict.WA: 1,
    Verdict.RE: 2,
    Verdict.TLE: 3,
    Verdict.MLE: 4,
    Verdict.CE: 5,
    Verdict.CONSTRAINT_VIOLATION: 6,
}
_MEMORY_MARKERS = (
    "memoryerror",
    "bad_alloc",
    "out of memory",
    "cannot allocate memory",
    "std::bad_alloc",
)
_slots = threading.BoundedSemaphore(settings.api_judge_workers)


@dataclass(frozen=True)
class TestCase:
    """One executable test case."""

    __test__ = False

    index: int
    label: str
    input: str
    expected: str
    is_public: bool = True


@dataclass
class TestOutcome:
    """Result of executing one test case."""

    test_case: TestCase
    verdict: Verdict
    actual: str
    stderr: str
    runtime_ms: int
    max_rss_mb: float = 0.0

    @property
    def passed(self) -> bool:
        return self.verdict is Verdict.AC


@dataclass
class JudgeResult:
    """Aggregated result for a submission."""

    verdict: Verdict
    message: str
    outcomes: list[TestOutcome] = field(default_factory=list)
    compile_output: str = ""
    runtime_ms: int = 0
    max_rss_mb: float = 0.0

    @property
    def passed_count(self) -> int:
        return sum(1 for outcome in self.outcomes if outcome.passed)

    @property
    def total_count(self) -> int:
        return len(self.outcomes)

    @property
    def stdout(self) -> str:
        if not self.outcomes:
            return ""
        return self.outcomes[0].actual[:2000]


def normalize_language(language: str) -> str:
    """Normalize a client language label to ``python``/``c``/``cpp``."""
    key = (language or "").strip().lower()
    normalized = _LANGUAGE_ALIASES.get(key)
    if normalized is None:
        raise UnsupportedLanguage(f"Unsupported language: {language}")
    return normalized


def extract_test_cases(
    content: Any,
    *,
    public_only: bool,
) -> list[TestCase]:
    """Extract executable test cases from a task ``content`` JSON object.

    Supports the current ``testCases`` shape and the ``problem.examples``
    fallback.  Non-public cases are filtered out when ``public_only`` is true.
    """
    if not isinstance(content, dict):
        return []

    raw_cases = content.get("testCases") or content.get("test_cases") or []
    if not isinstance(raw_cases, list):
        raw_cases = []

    if not raw_cases:
        problem = content.get("problem")
        examples = problem.get("examples") if isinstance(problem, dict) else None
        if isinstance(examples, list):
            raw_cases = [
                {
                    "input": example.get("input", ""),
                    "expected": example.get("output", ""),
                    "label": f"Sample Case #{index + 1}",
                    "isPublic": True,
                }
                for index, example in enumerate(examples)
                if isinstance(example, dict)
            ]

    test_cases: list[TestCase] = []
    for index, raw_case in enumerate(raw_cases):
        if not isinstance(raw_case, dict):
            continue
        is_public = bool(raw_case.get("isPublic", raw_case.get("is_public", True)))
        if public_only and not is_public:
            continue
        test_cases.append(
            TestCase(
                index=index + 1,
                label=str(raw_case.get("label") or f"Test Case #{index + 1}"),
                input=_stringify(raw_case.get("input", raw_case.get("stdin", ""))),
                expected=_stringify(
                    raw_case.get(
                        "expected",
                        raw_case.get("output", raw_case.get("expectedOutput", "")),
                    )
                ),
                is_public=is_public,
            )
        )
    return test_cases


def _stringify(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False, sort_keys=True)
    return str(value)


class Judge:
    """Compile once, execute every test case in an isolated sandbox."""

    def __init__(self, sandbox: Sandbox | None = None) -> None:
        self._sandbox = sandbox or Sandbox()

    def test(
        self,
        input_file: str | Path,
        output_file: str | Path,
        source: str,
        lang: str,
    ) -> CodeJudgeResponse:
        """Backwards-compatible single-test API used by the existing tests."""
        input_path = Path(input_file)
        output_path = Path(output_file)
        if not input_path.is_file() or not output_path.is_file():
            raise NoTestFound(f"{input_path}, {output_path}")

        test_case = TestCase(
            index=1,
            label="test",
            input=input_path.read_text(encoding="utf-8", errors="replace"),
            expected=output_path.read_text(encoding="utf-8", errors="replace"),
        )
        result = self.evaluate(source, lang, [test_case])
        return CodeJudgeResponse(verdict=result.verdict, message=result.message)

    def evaluate(
        self,
        source: str,
        language: str,
        test_cases: list[TestCase],
    ) -> JudgeResult:
        """Evaluate *source* against *test_cases* and return the aggregate."""
        language_key = normalize_language(language)
        _validate_source(source)
        if not test_cases:
            raise NoTestFound("No test cases are configured for this task")
        if len(test_cases) > settings.api_judge_max_test_cases:
            raise NoTestFound(
                f"Task has more than {settings.api_judge_max_test_cases} test cases"
            )
        for test_case in test_cases:
            if (
                len(test_case.input.encode("utf-8"))
                > settings.api_judge_max_input_bytes
            ):
                raise NoTestFound(f"Input of {test_case.label} exceeds the size limit")

        if not _slots.acquire(blocking=False):
            raise NoCodeJudge("All judge workers are busy")

        try:
            workdir = _create_workdir()
            try:
                return self._evaluate_in_workdir(
                    workdir=workdir,
                    source=source,
                    language=language_key,
                    test_cases=test_cases,
                )
            finally:
                shutil.rmtree(workdir, ignore_errors=True)
        finally:
            _slots.release()

    def _evaluate_in_workdir(
        self,
        *,
        workdir: Path,
        source: str,
        language: str,
        test_cases: list[TestCase],
    ) -> JudgeResult:
        source_path = workdir / f"main.{_EXT[language]}"
        source_path.write_text(source, encoding="utf-8")
        bin_dir = workdir / "bin"
        bin_dir.mkdir(mode=0o755)

        compile_result = self._compile(
            workdir=workdir,
            bin_dir=bin_dir,
            language=language,
        )
        if isinstance(compile_result, JudgeResult):
            return compile_result

        outcomes: list[TestOutcome] = []
        overall = Verdict.AC
        total_runtime_ms = 0
        max_rss_mb = 0.0

        for test_case in test_cases:
            result = self._sandbox.run(
                _run_command(language),
                workdir=workdir,
                stdin=test_case.input.encode("utf-8"),
                timeout=settings.api_judge_time_limit,
                memory_mb=settings.api_judge_memory,
                pids=settings.api_judge_pids,
            )
            verdict, actual = self._classify(result, test_case.expected)
            outcome = TestOutcome(
                test_case=test_case,
                verdict=verdict,
                actual=actual,
                stderr=result.stderr,
                runtime_ms=result.duration_ms,
                max_rss_mb=result.max_rss_mb,
            )
            outcomes.append(outcome)
            total_runtime_ms += result.duration_ms
            max_rss_mb = max(max_rss_mb, result.max_rss_mb)
            if _VERDICT_RANK[verdict] > _VERDICT_RANK[overall]:
                overall = verdict

        return JudgeResult(
            verdict=overall,
            message=_aggregate_message(overall, outcomes),
            outcomes=outcomes,
            runtime_ms=total_runtime_ms,
            max_rss_mb=round(max_rss_mb, 1),
        )

    def _compile(
        self,
        *,
        workdir: Path,
        bin_dir: Path,
        language: str,
    ) -> JudgeResult | None:
        if language == "python":
            return None

        command = (
            ["gcc", "-O2", "-fmax-errors=10", "/w/main.c", "-o", "/b/a", "-lm"]
            if language == "c"
            else [
                "g++",
                "-std=c++17",
                "-O2",
                "-Werror=vla",
                "-fmax-errors=10",
                "/w/main.cpp",
                "-o",
                "/b/a",
            ]
        )
        result = self._sandbox.run(
            command,
            workdir=workdir,
            timeout=settings.api_judge_compile_time_limit,
            memory_mb=settings.api_judge_compile_memory,
            writable_dir=bin_dir,
            pids=settings.api_judge_pids,
        )
        if result.timed_out:
            return JudgeResult(
                verdict=Verdict.CE,
                message="Compilation timed out",
                compile_output="Compilation timed out",
            )
        if result.output_exceeded:
            return JudgeResult(
                verdict=Verdict.CE,
                message="Compiler output exceeded the limit",
                compile_output=result.stderr,
            )
        if result.returncode != 0:
            message = result.stderr.strip() or "Compilation failed"
            return JudgeResult(
                verdict=Verdict.CE,
                message=message[:4000],
                compile_output=result.stderr,
            )
        return None

    @staticmethod
    def _classify(result: SandboxResult, expected: str) -> tuple[Verdict, str]:
        actual = result.stdout
        if result.timed_out:
            return Verdict.TLE, actual
        if result.output_exceeded or result.returncode == -25:
            return Verdict.WA, actual
        if result.returncode == 0:
            return (
                Verdict.AC
                if outputs_match(actual, expected, settings.api_judge_output_comparison)
                else Verdict.WA
            ), actual

        combined = f"{result.stdout}\n{result.stderr}".lower()
        if any(marker in combined for marker in _MEMORY_MARKERS):
            return Verdict.MLE, actual
        if result.returncode == -24:
            return Verdict.TLE, actual
        if result.returncode == -9 and result.duration_ms >= (
            settings.api_judge_time_limit * 1000 * 0.9
        ):
            return Verdict.TLE, actual
        return Verdict.RE, actual


def outputs_match(actual: str, expected: str, mode: str) -> bool:
    """Compare program output according to the configured comparison mode."""
    if mode == "exact":
        return actual == expected
    if mode == "trimmed_lines":
        actual_lines = [line.rstrip() for line in actual.strip().splitlines()]
        expected_lines = [line.rstrip() for line in expected.strip().splitlines()]
        return actual_lines == expected_lines
    return actual.split() == expected.split()


def _validate_source(source: str) -> None:
    if not isinstance(source, str) or not source.strip():
        raise NoSubmission("Empty source code")
    if "\x00" in source:
        raise NoSubmission("Source code contains a NUL byte")
    if len(source.encode("utf-8")) > settings.api_judge_max_source_bytes:
        raise NoSubmission(
            f"Source code exceeds {settings.api_judge_max_source_bytes} bytes"
        )


def _create_workdir() -> Path:
    settings.api_judge_temp_dir.mkdir(parents=True, exist_ok=True)
    settings.api_judge_temp_dir.chmod(0o700)
    workdir = Path(tempfile.mkdtemp(prefix="judge-", dir=settings.api_judge_temp_dir))
    workdir.chmod(0o755)
    return workdir


def _run_command(language: str) -> list[str]:
    if language == "python":
        return ["python3", "/w/main.py"]
    return ["/b/a"]


def _aggregate_message(verdict: Verdict, outcomes: list[TestOutcome]) -> str:
    failed = [outcome for outcome in outcomes if not outcome.passed]
    if verdict is Verdict.AC:
        return f"All {len(outcomes)} test cases passed"
    if not failed:
        return verdict.value
    first = failed[0]
    detail = first.stderr.strip()[:500]
    suffix = f": {detail}" if detail else ""
    return f"{verdict.value} on {first.test_case.label}{suffix}"


# ====================================================================
# HTTP endpoints
# ====================================================================


def _check_precompile_constraints(
    code: str,
    language: str,
    content: Any,
) -> JudgeResult | None:
    lang = _LANGUAGE_ALIASES.get(str(language or "").strip().lower(), "")
    if lang not in ("cpp", "c"):
        return None
    violation = validate_cpp_constraints(code, content)
    if not violation:
        return None
    detail = violation.reason
    if violation.rule_summary:
        detail = f"{detail}. {violation.rule_summary}"
    return JudgeResult(
        verdict=Verdict.CONSTRAINT_VIOLATION,
        message=detail,
    )


def _ensure_task_access(task: dict[str, Any], current_user: dict[str, Any]) -> None:
    if current_user.get("role") in ("admin", "tutor"):
        return
    node_id = task.get("node_id")
    if not node_id:
        return
    try:
        node = DatabaseService.get_roadmap_node_by_id(str(node_id))
    except DatabaseError:
        return
    if not node or not node.get("group_id"):
        return
    group = DatabaseService.get_group_by_id(str(node["group_id"]))
    if not group or str(group.get("user_id")) != str(current_user["id"]):
        raise _JudgeApiError(
            "Access denied. You do not own this course group.",
            status_code=403,
        )


@router.post("/runs")
def run_code(
    payload: ExerciseRunRequest,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
):
    """Run the public/sample test cases only (fast feedback)."""
    try:
        task = _load_coding_task(payload.taskId)
        _ensure_task_access(task, current_user)
        problem_content, problem_id, _problem_title, _is_archived = _resolve_task_problem(
            task, payload.problemId
        )
        violation_result = _check_precompile_constraints(
            payload.code, payload.language, problem_content
        )
        if violation_result is not None:
            result = violation_result
        else:
            test_cases = extract_test_cases(problem_content, public_only=True)
            result = Judge().evaluate(payload.code, payload.language, test_cases)
    except (_JudgeApiError, CodeJudgeError) as exc:
        return _judge_error_response(exc)
    response = _execution_payload(
        result=result,
        content=problem_content,
        public_only=True,
        action="run",
        code=payload.code,
    )
    response["problemId"] = problem_id
    return success_response(
        data=response,
        message="Run completed.",
    )


@router.post("/submissions")
def submit_code(
    payload: ExerciseSubmissionRequest,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
):
    """Grade all test cases, persist the submission and update progress."""
    try:
        task = _load_coding_task(payload.taskId)
        _ensure_task_access(task, current_user)
        problem_content, problem_id, problem_title, is_archived = _resolve_task_problem(
            task, payload.problemId
        )
        violation_result = _check_precompile_constraints(
            payload.code, payload.language, problem_content
        )
        if violation_result is not None:
            result = violation_result
        else:
            test_cases = extract_test_cases(problem_content, public_only=False)
            result = Judge().evaluate(payload.code, payload.language, test_cases)
    except (_JudgeApiError, CodeJudgeError) as exc:
        return _judge_error_response(exc)

    user_id = str(current_user["id"])
    prev_progress: dict[str, Any] | None = None
    try:
        prev_progress = DatabaseService.get_user_progress(user_id)
    except DatabaseError:
        prev_progress = None

    prev_completed_raw = (prev_progress or {}).get("completed_tasks")
    prev_completed = (
        {str(k): True for k, v in prev_completed_raw.items() if v}
        if isinstance(prev_completed_raw, dict)
        else {}
    )
    already_completed = bool(prev_completed.get(payload.taskId))

    prev_drafts_raw = (prev_progress or {}).get("code_drafts")
    merged_drafts = dict(prev_drafts_raw) if isinstance(prev_drafts_raw, dict) else {}
    existing_draft = merged_drafts.get(payload.taskId)
    prev_attempts = (
        int(existing_draft.get("passedAttempts") or existing_draft.get("attempts") or 0)
        if isinstance(existing_draft, dict)
        else 0
    )

    submission_id, recorded = _persist_submission(
        user_id=user_id,
        task_id=payload.taskId,
        code=payload.code,
        language=payload.language,
        result=result,
        problem_id=problem_id,
        problem_title=problem_title,
        problem_content=problem_content,
    )
    rewards: dict[str, Any] = {
        "newlyUnlocked": [],
        "xpEarned": 0,
        "nodeCompleted": False,
        "completedNode": None,
        "nextNodes": [],
    }
    if already_completed:
        attempt_count = max(1, prev_attempts)
        attempts_frozen = True
        if result.verdict is Verdict.AC:
            new_completed = {**prev_completed, payload.taskId: True}
            rewards = evaluate_task_completion_rewards(
                user_id,
                task_id=payload.taskId,
                event_type="coding_accepted",
                prev_completed_tasks=prev_completed,
                new_completed_tasks=new_completed,
                progress_row=prev_progress,
                node_metrics=payload.nodeMetrics,
            )
    else:
        attempt_count = prev_attempts + 1
        draft_entry = dict(existing_draft) if isinstance(existing_draft, dict) else {}
        draft_entry["attempts"] = attempt_count
        if result.verdict is Verdict.AC:
            attempts_frozen = True
            draft_entry["passedAttempts"] = attempt_count
            if submission_id:
                draft_entry["passedSubmissionId"] = submission_id
            merged_drafts[payload.taskId] = draft_entry
            new_completed = {**prev_completed, payload.taskId: True}
            try:
                DatabaseService.upsert_user_progress(
                    {
                        "user_id": user_id,
                        "completed_tasks": new_completed,
                        "code_drafts": merged_drafts,
                    }
                )
            except DatabaseError:
                _mark_task_completed(user_id=user_id, task_id=payload.taskId)
            rewards = evaluate_task_completion_rewards(
                user_id,
                task_id=payload.taskId,
                event_type="coding_accepted",
                prev_completed_tasks=prev_completed,
                new_completed_tasks=new_completed,
                progress_row=prev_progress,
                node_metrics=payload.nodeMetrics,
            )
        else:
            attempts_frozen = False
            merged_drafts[payload.taskId] = draft_entry
            try:
                DatabaseService.upsert_user_progress(
                    {
                        "user_id": user_id,
                        "code_drafts": merged_drafts,
                    }
                )
            except DatabaseError:
                pass

    response = _execution_payload(
        result=result,
        content=problem_content,
        public_only=False,
        action="submit",
        code=payload.code,
    )
    response["submissionId"] = submission_id
    response["recorded"] = recorded
    response["problemId"] = problem_id
    response["isArchivedProblem"] = is_archived
    response["attempts"] = attempt_count
    response["attemptsFrozen"] = attempts_frozen
    response["taskCompleted"] = already_completed or (result.verdict is Verdict.AC)
    response.update(rewards)
    return success_response(data=response, message="Submission graded.")


@router.get("/nodes/{node_id}/submissions")
def list_node_submissions(
    node_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
    limit: int = Query(default=50, ge=1, le=100),
    problem_id: str | None = Query(default=None),
):
    """List the current user's coding submissions and problem versions for a node."""
    try:
        _ensure_node_access(node_id, current_user)
        node_tasks = DatabaseService.get_tasks_by_node_id(node_id)
    except _JudgeApiError as exc:
        return _judge_error_response(exc)
    except DatabaseError as exc:
        logger.exception("Failed to load node tasks for submissions")
        return error_response(
            message="Database service is currently unavailable.",
            status_code=503,
        )

    coding_tasks = [
        t for t in node_tasks if str(t.get("task_type") or "").lower() == "coding"
    ]
    if not coding_tasks:
        return success_response(
            data={
                "nodeId": node_id,
                "taskId": None,
                "currentProblemId": None,
                "problems": [],
                "submissions": [],
            },
            message="No coding task found for this node.",
        )

    primary_task = coding_tasks[0]
    task_ids = [str(t["id"]) for t in coding_tasks if t.get("id")]
    problems = list_task_problems_for_client(primary_task)
    problems_by_id = {p["problemId"]: p for p in problems if p.get("problemId")}
    current_problem_id = problems[0]["problemId"] if problems else None

    try:
        rows = DatabaseService.get_submissions_by_user_and_tasks(
            str(current_user["id"]),
            task_ids,
            limit=limit,
        )
    except DatabaseError:
        logger.exception("Failed to load user submissions for node=%s", node_id)
        return error_response(
            message="Database service is currently unavailable.",
            status_code=503,
        )

    serialized_all = [
        _serialize_submission_row(
            row,
            problems_by_id=problems_by_id,
            current_problem_id=current_problem_id,
        )
        for row in rows
    ]

    stats_by_problem: dict[str, dict[str, Any]] = {}
    for sub in serialized_all:
        pid = sub.get("problemId")
        if not pid:
            continue
        stat = stats_by_problem.setdefault(
            pid,
            {"submissionCount": 0, "bestVerdict": None},
        )
        stat["submissionCount"] += 1
        verdict = sub.get("verdict")
        if verdict == "AC" or stat["bestVerdict"] is None:
            stat["bestVerdict"] = verdict

    enriched_problems = []
    for p in problems:
        stat = stats_by_problem.get(p["problemId"], {})
        enriched_problems.append(
            {
                **p,
                "submissionCount": stat.get("submissionCount", 0),
                "bestVerdict": stat.get("bestVerdict"),
            }
        )

    filtered_submissions = (
        [s for s in serialized_all if s.get("problemId") == problem_id]
        if problem_id
        else serialized_all
    )

    return success_response(
        data={
            "nodeId": node_id,
            "taskId": str(primary_task.get("id") or ""),
            "currentProblemId": current_problem_id,
            "problems": enriched_problems,
            "submissions": filtered_submissions,
        },
        message="Submissions retrieved.",
    )


@router.get("/submissions/{submission_id}")
def get_submission_detail(
    submission_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
):
    """Return a single submission with its matched sanitized problem statement."""
    try:
        row = DatabaseService.get_submission_by_id(submission_id)
    except DatabaseError:
        logger.exception("Failed to load submission=%s", submission_id)
        return error_response(
            message="Database service is currently unavailable.",
            status_code=503,
        )

    if not row:
        return error_response(message="Submission not found.", status_code=404)

    is_privileged = current_user.get("role") in ("admin", "tutor")
    if str(row.get("user_id")) != str(current_user["id"]) and not is_privileged:
        return error_response(
            message="Access denied for this submission.",
            status_code=403,
        )

    task_id = str(row.get("task_id") or "")
    problems_by_id: dict[str, dict[str, Any]] = {}
    current_problem_id: str | None = None
    if task_id:
        try:
            task = DatabaseService.get_task_by_id(task_id)
        except DatabaseError:
            task = None
        if task:
            problems = list_task_problems_for_client(task)
            problems_by_id = {p["problemId"]: p for p in problems if p.get("problemId")}
            current_problem_id = problems[0]["problemId"] if problems else None

    serialized = _serialize_submission_row(
        row,
        problems_by_id=problems_by_id,
        current_problem_id=current_problem_id,
    )
    return success_response(
        data={"submission": serialized},
        message="Submission retrieved.",
    )


@router.get("/tasks/{task_id}/problems/{problem_id}")
def get_task_problem_version(
    task_id: str,
    problem_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
):
    """Load a sanitized problem version (current or archived) for practice/re-attempt."""
    try:
        task = _load_coding_task(task_id)
        node_id = str(task.get("node_id") or "")
        if node_id:
            _ensure_node_access(node_id, current_user)
        problem_content, resolved_pid, resolved_title, is_archived = _resolve_task_problem(
            task, problem_id
        )
    except _JudgeApiError as exc:
        return _judge_error_response(exc)
    except DatabaseError:
        return error_response(
            message="Database service is currently unavailable.",
            status_code=503,
        )

    sanitized = sanitize_problem_content(
        problem_content,
        title=resolved_title,
        include_history_summary=False,
    )
    sanitized["id"] = task_id
    sanitized["nodeId"] = node_id or None
    sanitized["type"] = "coding"
    return success_response(
        data={
            "taskId": task_id,
            "problemId": resolved_pid,
            "title": resolved_title,
            "isArchived": is_archived,
            "problem": sanitized,
        },
        message="Problem version retrieved.",
    )


def _load_coding_task(task_id: str) -> dict[str, Any]:
    try:
        task = DatabaseService.get_task_by_id(task_id)
    except DatabaseError as exc:
        raise _JudgeApiError(
            "Database service is currently unavailable.", status_code=503
        ) from exc

    if not task:
        raise _JudgeApiError("Task not found.", status_code=404)
    if task.get("task_type") != "coding":
        raise _JudgeApiError("This task is not a coding exercise.", status_code=400)
    return task


def _resolve_task_problem(
    task: dict[str, Any],
    problem_id: str | None,
) -> tuple[dict[str, Any], str, str, bool]:
    try:
        return resolve_problem_content(task, problem_id)
    except ProblemVersionNotFoundError as exc:
        raise _JudgeApiError(str(exc), status_code=404) from exc


def _ensure_node_access(node_id: str, current_user: dict[str, Any]) -> dict[str, Any]:
    node = DatabaseService.get_roadmap_node_by_id(node_id)
    if not node:
        raise _JudgeApiError("Roadmap node not found.", status_code=404)
    group_id = node.get("group_id")
    if group_id and current_user.get("role") not in ("admin", "tutor"):
        group = DatabaseService.get_group_by_id(str(group_id))
        if not group or str(group.get("user_id")) != str(current_user["id"]):
            raise _JudgeApiError(
                "Access denied for this course group.",
                status_code=403,
            )
    return node


class _JudgeApiError(Exception):
    def __init__(self, message: str, *, status_code: int) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _judge_error_response(exc: Exception):
    if isinstance(exc, _JudgeApiError):
        return error_response(message=exc.message, status_code=exc.status_code)
    if isinstance(exc, UnsupportedLanguage):
        return error_response(message=str(exc), status_code=400)
    if isinstance(exc, (NoSubmission, NoTestFound)):
        return error_response(message=str(exc), status_code=422)
    if isinstance(exc, (NoSandbox, NoCodeJudge)):
        return error_response(message=str(exc), status_code=503)
    logger.exception("Unexpected judge failure")
    return error_response(message="Code judge failed.", status_code=500)


def _execution_payload(
    *,
    result: JudgeResult,
    content: Any,
    public_only: bool,
    action: str,
    code: str = "",
) -> dict[str, Any]:
    status = "success" if result.verdict is Verdict.AC else "failed"
    error_type = _error_type(result.verdict)
    test_case_results = [
        _test_case_payload(outcome, public_only=public_only)
        for outcome in result.outcomes
    ]
    first_failed_test = next(
        (item for item in test_case_results if not item.get("passed")),
        None,
    )
    payload: dict[str, Any] = {
        "action": action,
        "verdict": result.verdict.value,
        "status": status,
        "metrics": {
            "runtimeMs": result.runtime_ms,
            "memoryMb": f"{result.max_rss_mb:.1f} MB",
        },
        "passedCount": result.passed_count,
        "totalCount": result.total_count,
        "testCases": test_case_results,
        "test_results": test_case_results,
        "first_failed_test": first_failed_test,
        "stdout": result.stdout,
    }
    if error_type:
        payload["errorType"] = error_type
        payload["errorTitle"] = _error_title(result, error_type)
        payload["errorMessage"] = result.message
    if action in ("run", "submit"):
        payload["complexity"] = _complexity_payload(
            content, code=code, verdict=result.verdict
        )
    return payload


def _test_case_payload(outcome: TestOutcome, *, public_only: bool) -> dict[str, Any]:
    test_case = outcome.test_case
    is_visible = bool(public_only or test_case.is_public)
    item: dict[str, Any] = {
        "id": test_case.index,
        "index": test_case.index,
        "label": test_case.label,
        "is_sample": bool(test_case.is_public),
        "passed": outcome.passed,
        "status": "passed" if outcome.passed else outcome.verdict.value,
        "hidden": not is_visible,
    }
    if is_visible:
        item.update(
            {
                "input": test_case.input,
                "expected": test_case.expected,
                "expected_output": test_case.expected,
                "actual": outcome.actual,
                "actual_output": outcome.actual,
            }
        )
    else:
        item.update(
            {
                "input": "",
                "expected": "",
                "expected_output": "",
                "actual": "",
                "actual_output": "",
            }
        )
    if not outcome.passed:
        if is_visible:
            err_detail = outcome.stderr.strip()[:400] if outcome.stderr else ""
            item["error"] = (
                f"{outcome.verdict.value}: {err_detail}" if err_detail else outcome.verdict.value
            )
        else:
            item["error"] = outcome.verdict.value
    return item


def _error_type(verdict: Verdict) -> str | None:
    return {
        Verdict.CE: "Compilation Error",
        Verdict.RE: "Runtime Error",
        Verdict.WA: "Wrong Answer",
        Verdict.TLE: "Time Limit Exceeded",
        Verdict.MLE: "Memory Limit Exceeded",
        Verdict.CONSTRAINT_VIOLATION: "Constraint Violation",
    }.get(verdict)


def _error_title(result: JudgeResult, error_type: str) -> str:
    if result.verdict is Verdict.CE:
        return "Compilation failed"
    if result.verdict is Verdict.CONSTRAINT_VIOLATION:
        return "Library Constraint Violation"
    failed = next((outcome for outcome in result.outcomes if not outcome.passed), None)
    if failed is None:
        return error_type
    return f"{error_type} on {failed.test_case.label}"


def _complexity_payload(
    content: Any,
    *,
    code: str = "",
    verdict: Verdict = Verdict.AC,
) -> dict[str, Any]:
    estimated = estimate_cpp_complexity(code) if code else None
    analysis = content.get("analysis") if isinstance(content, dict) else None
    if not isinstance(analysis, dict):
        analysis = {}
    time_c = estimated.time_complexity if estimated else (analysis.get("timeComplexity") or "O(1)")
    space_c = estimated.space_complexity if estimated else (analysis.get("spaceComplexity") or "O(1)")
    is_passed = verdict is Verdict.AC
    if is_passed:
        note = (estimated.note if estimated else "") or analysis.get("optimalNote") or "All asymptotic bounds satisfied."
    else:
        note = f"Execution did not pass ({verdict.value}). Fix errors before evaluating optimality."
    return {
        "timeComplexity": time_c,
        "spaceComplexity": space_c,
        "optimal": is_passed,
        "optimalNote": note,
    }


def _persist_submission(
    *,
    user_id: str,
    task_id: str,
    code: str,
    language: str,
    result: JudgeResult,
    problem_id: str | None = None,
    problem_title: str | None = None,
    problem_content: dict[str, Any] | None = None,
) -> tuple[str | None, bool]:
    status = {
        Verdict.AC: "success",
        Verdict.CE: "compilation_error",
        Verdict.TLE: "timeout",
    }.get(result.verdict, "failed")
    error_details: dict[str, Any] = {
        "verdict": result.verdict.value,
    }
    if result.verdict is not Verdict.AC:
        error_details["message"] = result.message
    if problem_id:
        error_details["problemId"] = problem_id
    if problem_title:
        error_details["problemTitle"] = problem_title
    if isinstance(problem_content, dict):
        error_details["problemSnapshot"] = sanitize_problem_content(
            {
                **problem_content,
                **({"title": problem_title} if problem_title else {}),
                **({"problemId": problem_id} if problem_id else {}),
            },
            title=problem_title or "",
            include_history_summary=False,
        )

    payload = {
        "user_id": user_id,
        "task_id": task_id,
        "action_type": "submit",
        "status": status,
        "code": code,
        "language": language,
        "passed_test_cases": result.passed_count,
        "total_test_cases": result.total_count,
        "runtime_ms": result.runtime_ms,
        "memory_mb": f"{result.max_rss_mb:.1f} MB",
        "stdout": result.stdout,
        "error_details": error_details,
        "test_case_results": [
            _test_case_payload(outcome, public_only=False)
            for outcome in result.outcomes
        ],
    }
    try:
        record = DatabaseService.record_submission(payload)
    except DatabaseError:
        logger.exception("Failed to persist code submission")
        return None, False
    return (str(record.get("id")) if record and record.get("id") else None), True


def _parse_error_details(raw_details: Any) -> dict[str, Any]:
    if isinstance(raw_details, dict):
        return raw_details
    if isinstance(raw_details, str) and raw_details.strip():
        try:
            parsed = json.loads(raw_details)
            if isinstance(parsed, dict):
                return parsed
        except ValueError:
            return {"message": raw_details}
        return {"message": raw_details}
    return {}


def _mask_test_case_results(raw_results: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_results, list):
        return []
    masked: list[dict[str, Any]] = []
    for idx, tc in enumerate(raw_results):
        if not isinstance(tc, dict):
            continue
        is_hidden = bool(tc.get("hidden")) or (tc.get("isPublic") is False)
        item: dict[str, Any] = {
            "id": tc.get("id") if isinstance(tc.get("id"), int) else idx + 1,
            "label": str(
                tc.get("label")
                or (f"Hidden Test #{idx + 1}" if is_hidden else f"Test Case #{idx + 1}")
            ),
            "passed": bool(tc.get("passed")),
            "input": "" if is_hidden else str(tc.get("input") or ""),
            "expected": "" if is_hidden else str(tc.get("expected") or tc.get("expectedOutput") or ""),
            "actual": "" if is_hidden else str(tc.get("actual") or tc.get("actualOutput") or ""),
        }
        if is_hidden:
            item["hidden"] = True
        if tc.get("error"):
            item["error"] = str(tc["error"])
        masked.append(item)
    return masked


def _infer_verdict_from_status(raw_status: str) -> str:
    lower = str(raw_status or "").strip().lower()
    if lower == "success":
        return Verdict.AC.value
    if lower == "compilation_error":
        return Verdict.CE.value
    if lower == "timeout":
        return Verdict.TLE.value
    return Verdict.WA.value


def _serialize_submission_row(
    row: dict[str, Any],
    *,
    problems_by_id: dict[str, dict[str, Any]],
    current_problem_id: str | None,
) -> dict[str, Any]:
    details = _parse_error_details(row.get("error_details"))
    raw_pid = str(details.get("problemId") or "").strip() or None
    raw_title = str(details.get("problemTitle") or "").strip() or None
    raw_snapshot = details.get("problemSnapshot")

    matched_problem: dict[str, Any] | None = None
    if isinstance(raw_snapshot, dict):
        matched_problem = sanitize_problem_content(
            raw_snapshot,
            title=raw_title or "",
            include_history_summary=False,
        )
        if not raw_pid:
            raw_pid = matched_problem.get("problemId")
        if not raw_title:
            raw_title = str(matched_problem.get("title") or "").strip() or None

    if raw_pid and raw_pid in problems_by_id:
        entry = problems_by_id[raw_pid]
        if matched_problem is None:
            matched_problem = entry.get("problem")
        if not raw_title:
            raw_title = entry.get("title")
    elif raw_pid is None and len(problems_by_id) == 1 and current_problem_id:
        entry = problems_by_id[current_problem_id]
        raw_pid = current_problem_id
        raw_title = raw_title or entry.get("title")
        matched_problem = matched_problem or entry.get("problem")

    verdict = str(details.get("verdict") or "").strip().upper()
    if verdict not in {v.value for v in Verdict}:
        verdict = _infer_verdict_from_status(str(row.get("status") or ""))

    error_message = details.get("message")
    if error_message is not None:
        error_message = str(error_message)

    return {
        "id": str(row.get("id") or ""),
        "taskId": str(row.get("task_id") or ""),
        "problemId": raw_pid,
        "problemTitle": raw_title or "Original Problem",
        "isCurrentProblem": bool(
            raw_pid and current_problem_id and raw_pid == current_problem_id
        ),
        "canRedo": bool(raw_pid and raw_pid in problems_by_id),
        "actionType": str(row.get("action_type") or "submit"),
        "status": str(row.get("status") or "failed"),
        "verdict": verdict,
        "code": str(row.get("code") or ""),
        "language": str(row.get("language") or "C++"),
        "passedCount": int(row.get("passed_test_cases") or 0),
        "totalCount": int(row.get("total_test_cases") or 0),
        "runtimeMs": int(row.get("runtime_ms") or 0),
        "memoryMb": str(row.get("memory_mb") or "0 MB"),
        "stdout": str(row.get("stdout") or ""),
        "errorMessage": error_message,
        "testCases": _mask_test_case_results(row.get("test_case_results")),
        "submittedAt": row.get("submitted_at"),
        "problem": matched_problem,
    }


def _mark_task_completed(*, user_id: str, task_id: str) -> None:
    try:
        DatabaseService.mark_task_completed(user_id, task_id, True)
    except DatabaseError:
        logger.exception("Failed to update progress after successful submission")


__all__ = [
    "Judge",
    "JudgeResult",
    "TestCase",
    "TestOutcome",
    "extract_test_cases",
    "normalize_language",
    "outputs_match",
    "router",
]
