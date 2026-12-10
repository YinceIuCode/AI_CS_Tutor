from __future__ import annotations

import copy
import hashlib
import json
import uuid
from datetime import datetime, timezone
from typing import Any

MAX_PROBLEM_HISTORY = 10

CODING_SOLUTION_KEYS = (
    "solution_code",
    "solutionCode",
    "reference_solution",
    "referenceSolution",
)


class ProblemVersionNotFoundError(KeyError):
    """Raised when a requested problemId does not exist on a coding task."""


def generate_problem_id() -> str:
    """Return a unique opaque problem version identifier."""
    return f"prob_{uuid.uuid4().hex[:12]}"


def ensure_problem_id(content: Any, title: str = "") -> str:
    """Return ``content['problemId']`` or a deterministic fallback ID."""
    if isinstance(content, dict):
        existing = str(
            content.get("problemId") or content.get("problem_id") or ""
        ).strip()
        if existing:
            return existing

        problem_obj = content.get("problem")
        stmt = (
            content.get("problemStatement")
            or (problem_obj.get("description") if isinstance(problem_obj, dict) else "")
            or content.get("description")
            or ""
        )
        starter = content.get("starterCode") or content.get("initialCode") or ""
        seed = json.dumps(
            {
                "title": title or content.get("title") or "",
                "stmt": stmt if isinstance(stmt, str) else json.dumps(stmt, sort_keys=True),
                "starter": starter,
            },
            ensure_ascii=False,
            sort_keys=True,
        )
    else:
        seed = title or "coding-problem"

    digest = hashlib.sha256(seed.encode("utf-8", errors="replace")).hexdigest()[:12]
    return f"prob_{digest}"


def _extract_history_list(raw_content: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_content, dict):
        return []
    raw_history = raw_content.get("problemHistory") or raw_content.get("problem_history")
    if not isinstance(raw_history, list):
        return []
    return [copy.deepcopy(item) for item in raw_history if isinstance(item, dict)]


def build_problem_history_summary(raw_content: Any) -> list[dict[str, Any]]:
    """Build lightweight metadata entries for archived problems (no tests or solutions)."""
    history = _extract_history_list(raw_content)
    summary: list[dict[str, Any]] = []
    for entry in reversed(history):
        title = str(entry.get("title") or "").strip()
        pid = ensure_problem_id(entry, title)
        summary.append(
            {
                "problemId": pid,
                "title": title or "Archived Problem",
                "language": str(entry.get("language") or "C++"),
                "archivedAt": entry.get("archivedAt"),
            }
        )
    return summary


def sanitize_problem_content(
    raw_content: Any,
    *,
    title: str = "",
    include_history_summary: bool = True,
) -> dict[str, Any]:
    """Strip hidden tests, solutions, and raw ``problemHistory`` before client delivery."""
    content = copy.deepcopy(raw_content) if isinstance(raw_content, dict) else {}
    resolved_title = title or str(content.get("title") or "").strip()
    content["problemId"] = ensure_problem_id(content, resolved_title)
    if resolved_title and not content.get("title"):
        content["title"] = resolved_title

    for key in CODING_SOLUTION_KEYS:
        content.pop(key, None)

    problem = content.get("problem")
    if isinstance(problem, dict):
        for key in CODING_SOLUTION_KEYS:
            problem.pop(key, None)

    for key in ("testCases", "test_cases"):
        test_cases = content.get(key)
        if isinstance(test_cases, list):
            content[key] = [
                test_case
                for test_case in test_cases
                if isinstance(test_case, dict)
                and bool(test_case.get("isPublic", test_case.get("is_public", True)))
            ]

    if include_history_summary:
        summary = build_problem_history_summary(content)
        if summary:
            content["problemHistorySummary"] = summary

    content.pop("problemHistory", None)
    content.pop("problem_history", None)
    return content


def build_archived_problem_entry(task_row: dict[str, Any] | None) -> dict[str, Any] | None:
    """Create a self-contained problem snapshot from an outgoing coding task row."""
    if not isinstance(task_row, dict):
        return None
    raw_content = task_row.get("content")
    if not isinstance(raw_content, dict):
        return None

    has_substance = any(
        bool(raw_content.get(k))
        for k in ("problemStatement", "problem", "starterCode", "initialCode", "testCases", "test_cases")
    )
    if not has_substance:
        return None

    title = str(task_row.get("title") or raw_content.get("title") or "").strip()
    problem_id = ensure_problem_id(raw_content, title)

    snapshot = copy.deepcopy(raw_content)
    snapshot.pop("problemHistory", None)
    snapshot.pop("problem_history", None)
    snapshot.pop("problemHistorySummary", None)
    for key in CODING_SOLUTION_KEYS:
        snapshot.pop(key, None)
    problem_obj = snapshot.get("problem")
    if isinstance(problem_obj, dict):
        for key in CODING_SOLUTION_KEYS:
            problem_obj.pop(key, None)

    snapshot["problemId"] = problem_id
    if title:
        snapshot["title"] = title
    snapshot["language"] = str(snapshot.get("language") or "C++")
    snapshot["archivedAt"] = datetime.now(timezone.utc).isoformat()
    if task_row.get("created_at") and not snapshot.get("createdAt"):
        snapshot["createdAt"] = task_row.get("created_at")
    return snapshot


def merge_problem_history(
    existing_task: dict[str, Any] | None,
    *,
    max_items: int = MAX_PROBLEM_HISTORY,
) -> list[dict[str, Any]]:
    """Append the outgoing problem snapshot to ``problemHistory`` and cap at ``max_items``."""
    if not isinstance(existing_task, dict):
        return []

    prior_history = _extract_history_list(existing_task.get("content"))
    outgoing_snapshot = build_archived_problem_entry(existing_task)
    combined = [*prior_history, *([outgoing_snapshot] if outgoing_snapshot else [])]

    deduped_reversed: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for item in reversed(combined):
        pid = ensure_problem_id(item, str(item.get("title") or ""))
        item["problemId"] = pid
        if pid in seen_ids:
            continue
        seen_ids.add(pid)
        deduped_reversed.append(item)

    capped = list(reversed(deduped_reversed[: max(1, max_items)]))
    return capped


def resolve_problem_content(
    task: dict[str, Any],
    problem_id: str | None = None,
) -> tuple[dict[str, Any], str, str, bool]:
    """Resolve active or archived problem content for execution and grading."""
    raw_content = task.get("content") if isinstance(task.get("content"), dict) else {}
    active_title = str(task.get("title") or raw_content.get("title") or "Coding Challenge").strip()
    active_id = ensure_problem_id(raw_content, active_title)

    requested = str(problem_id or "").strip()
    if not requested or requested == active_id:
        return raw_content, active_id, active_title, False

    for entry in _extract_history_list(raw_content):
        entry_title = str(entry.get("title") or active_title).strip()
        entry_id = ensure_problem_id(entry, entry_title)
        if entry_id == requested:
            return entry, entry_id, entry_title, True

    raise ProblemVersionNotFoundError(
        f"Problem version '{requested}' was not found for task '{task.get('id')}'."
    )


def list_task_problems_for_client(task: dict[str, Any]) -> list[dict[str, Any]]:
    """Return sanitized problem versions for a coding task (current first, then archived)."""
    raw_content = task.get("content") if isinstance(task.get("content"), dict) else {}
    active_title = str(task.get("title") or raw_content.get("title") or "Coding Challenge").strip()
    active_sanitized = sanitize_problem_content(
        raw_content,
        title=active_title,
        include_history_summary=False,
    )
    problems: list[dict[str, Any]] = [
        {
            "problemId": active_sanitized["problemId"],
            "title": active_sanitized.get("title") or active_title,
            "language": str(active_sanitized.get("language") or "C++"),
            "isCurrent": True,
            "archivedAt": None,
            "problem": active_sanitized,
        }
    ]

    for entry in reversed(_extract_history_list(raw_content)):
        entry_title = str(entry.get("title") or active_title).strip()
        sanitized = sanitize_problem_content(
            entry,
            title=entry_title,
            include_history_summary=False,
        )
        problems.append(
            {
                "problemId": sanitized["problemId"],
                "title": sanitized.get("title") or entry_title,
                "language": str(sanitized.get("language") or "C++"),
                "isCurrent": False,
                "archivedAt": entry.get("archivedAt"),
                "problem": sanitized,
            }
        )
    return problems
