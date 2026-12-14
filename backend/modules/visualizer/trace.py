from __future__ import annotations

import time
from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from modules.authenticate.deps import get_optional_current_user
from services.gamification import check_and_unlock_achievements
from services.visualizer.adapter import adapt_opt_trace, run_python_isolated
from services.visualizer.cpp_gdb_runner import run_cpp_gdb

router = APIRouter(prefix="/api/visualizer", tags=["Visualizer"])


class VisualizerTraceRequest(BaseModel):
    code: str = Field(..., description="Source code to trace")
    language: Literal["cpp", "python"] = Field(..., description="Target language")
    stdin: str = Field(default="", description="Optional standard input")


def _attach_visualize_rewards(
    response: dict[str, Any],
    current_user: dict[str, Any] | None,
) -> dict[str, Any]:
    newly_unlocked = (
        check_and_unlock_achievements(str(current_user["id"]), "visualize")
        if current_user and current_user.get("id")
        else []
    )
    xp_earned = sum(int(item.get("xpReward") or 0) for item in newly_unlocked)
    response["newlyUnlocked"] = newly_unlocked
    response["xpEarned"] = xp_earned
    response["nodeCompleted"] = False
    response["nextNodes"] = []
    return response


@router.post("/trace")
def create_execution_trace(
    payload: VisualizerTraceRequest,
    current_user: dict[str, Any] | None = Depends(get_optional_current_user),
) -> dict[str, Any]:
    code = payload.code or ""
    if not code.strip():
        return {
            "ok": False,
            "error_type": "compile",
            "message": "Source code is empty.",
            "line": 1,
        }

    started = time.perf_counter()

    if payload.language == "python":
        try:
            compile(code, "main.py", "exec")
        except SyntaxError as exc:
            return {
                "ok": False,
                "error_type": "compile",
                "message": f"SyntaxError: {exc.msg}",
                "line": int(exc.lineno or 1),
            }

        raw_result = run_python_isolated(code, payload.stdin)
        raw_trace = raw_result.get("trace") if isinstance(raw_result, dict) else []
        if not isinstance(raw_trace, list):
            raw_trace = []

        if raw_result.get("error") and not raw_trace:
            return {
                "ok": False,
                "error_type": "runtime",
                "message": str(raw_result["error"]),
                "line": 1,
            }
        duration_ms = max(1, int((time.perf_counter() - started) * 1000))
        trace, runtime_error = adapt_opt_trace(raw_trace, duration_ms=duration_ms)

        response: dict[str, Any] = {
            "ok": True,
            "trace": trace,
        }
        if runtime_error:
            response["runtime_error"] = runtime_error
        return _attach_visualize_rewards(response, current_user)

    result = run_cpp_gdb(code, payload.stdin)
    if not isinstance(result, dict):
        return {
            "ok": False,
            "error_type": "environment",
            "message": "Invalid response from C++ visualizer backend.",
            "line": 1,
        }

    if not result.get("ok"):
        return {
            "ok": False,
            "error_type": str(result.get("error_type") or "runtime"),
            "message": str(result.get("message") or "C++ trace failed."),
            "line": int(result.get("line") or 1),
        }

    trace = result.get("trace")
    if not isinstance(trace, dict) or not isinstance(trace.get("steps"), list):
        return {
            "ok": False,
            "error_type": "environment",
            "message": "Malformed trace payload from C++ tracer.",
            "line": 1,
        }

    duration_ms = max(1, int((time.perf_counter() - started) * 1000))
    trace["durationMs"] = duration_ms
    trace["totalSteps"] = len(trace["steps"])

    response = {
        "ok": True,
        "trace": trace,
    }
    if result.get("runtime_error"):
        response["runtime_error"] = str(result["runtime_error"])
    return _attach_visualize_rewards(response, current_user)
