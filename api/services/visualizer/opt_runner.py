"""OPT Backend Runner: drives Docker `opt-cpp-backend` for C++ and `pg_logger.py` for Python."""

from __future__ import annotations

import json
import subprocess
import sys
import types
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parent
DOCKER_IMAGE = "opt-cpp-backend"
CPP_TIMEOUT_SECONDS = 10


def _ensure_imp_shim() -> None:
    """Provide a lightweight `imp` module shim for Python 3.12+ so OPT's pg_logger.py imports cleanly."""
    if "imp" not in sys.modules:
        shim = types.ModuleType("imp")
        shim.new_module = lambda name: types.ModuleType(name)  # type: ignore[attr-defined]
        sys.modules["imp"] = shim


def run_cpp(code: str, stdin: str = "") -> dict[str, Any]:
    """Execute C++ code inside isolated Docker `opt-cpp-backend` container and return OPT trace JSON."""
    cmd = [
        "docker",
        "run",
        "--rm",
        "--user=netuser",
        "--network",
        "none",
        "--memory=256m",
        "--cap-drop",
        "all",
        DOCKER_IMAGE,
        "python",
        "/tmp/opt-cpp-backend/run_cpp_backend.py",
        code,
        "cpp",
    ]
    try:
        proc = subprocess.run(
            cmd,
            input=stdin if stdin else None,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=CPP_TIMEOUT_SECONDS,
        )
    except FileNotFoundError:
        return {
            "code": code,
            "error": "Không tìm thấy lệnh `docker` trong PATH. Hãy đảm bảo Docker Desktop đang chạy.",
            "trace": [
                {
                    "event": "uncaught_exception",
                    "exception_msg": "Docker CLI not found in PATH.",
                    "line": 1,
                }
            ],
        }
    except subprocess.TimeoutExpired:
        return {
            "code": code,
            "error": f"Quá thời gian thực thi ({CPP_TIMEOUT_SECONDS}s) — có thể code chứa vòng lặp vô hạn.",
            "trace": [
                {
                    "event": "uncaught_exception",
                    "exception_msg": f"Execution timed out after {CPP_TIMEOUT_SECONDS}s (possible infinite loop).",
                    "line": 1,
                }
            ],
        }

    stdout = proc.stdout.strip()
    if not stdout:
        err_detail = proc.stderr.strip() or f"Docker exited with code {proc.returncode}"
        return {
            "code": code,
            "error": err_detail,
            "trace": [
                {
                    "event": "uncaught_exception",
                    "exception_msg": err_detail[:500],
                    "line": 1,
                }
            ],
        }

    # Parse JSON output (last non-empty line or full stdout)
    try:
        data = json.loads(stdout)
    except json.JSONDecodeError:
        json_line = next(
            (l for l in reversed(stdout.splitlines()) if l.strip().startswith("{")),
            None,
        )
        if not json_line:
            return {
                "code": code,
                "error": f"Không thể đọc JSON từ opt-cpp-backend: {stdout[:300]}",
                "trace": [
                    {
                        "event": "uncaught_exception",
                        "exception_msg": f"Invalid backend JSON output: {stdout[:300]}",
                        "line": 1,
                    }
                ],
            }
        data = json.loads(json_line)

    if not isinstance(data, dict) or "trace" not in data:
        return {
            "code": code,
            "error": "Phản hồi từ opt-cpp-backend thiếu trường `trace`.",
            "trace": [],
        }

    return data


def run_python(code: str, stdin: str = "") -> dict[str, Any]:
    """Execute Python code via OPT's pg_logger.py and return standard OPT `{ code, trace }` JSON."""
    if str(BACKEND_DIR) not in sys.path:
        sys.path.insert(0, str(BACKEND_DIR))

    _ensure_imp_shim()
    import pg_logger  # type: ignore[import-not-found]

    raw_input_lst = stdin.splitlines() if stdin else []
    raw_input_json = json.dumps(raw_input_lst) if raw_input_lst else ""

    captured: dict[str, Any] = {"code": code, "trace": []}

    def finalizer(input_code: str, output_trace: list[dict[str, Any]]) -> None:
        captured["code"] = input_code
        captured["trace"] = output_trace

    try:
        pg_logger.exec_script_str_local(
            code,
            raw_input_json,
            False,
            False,
            finalizer,
            allow_all_modules=False,
        )
    except Exception as exc:
        if not captured["trace"]:
            return {
                "code": code,
                "error": f"{type(exc).__name__}: {exc}",
                "trace": [
                    {
                        "event": "uncaught_exception",
                        "exception_msg": f"{type(exc).__name__}: {exc}",
                        "line": getattr(exc, "lineno", 1),
                    }
                ],
            }

    return captured
