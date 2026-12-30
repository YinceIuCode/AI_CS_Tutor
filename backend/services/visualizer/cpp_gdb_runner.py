from __future__ import annotations

import json
import subprocess
from typing import Any

DOCKER_IMAGE = "offbyone-cpp-tracer"
DOCKER_TIMEOUT_SECONDS = 12


def run_cpp_gdb(code: str, stdin_data: str = "") -> dict[str, Any]:
    payload = json.dumps({"code": code, "stdin": stdin_data})
    cmd = [
        "docker",
        "run",
        "--rm",
        "-i",
        "--network",
        "none",
        "--memory=256m",
        "--cpus=1",
        "--pids-limit=64",
        "--read-only",
        "--tmpfs",
        "/tmp:rw,exec,nosuid,size=64m",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        DOCKER_IMAGE,
    ]

    try:
        proc = subprocess.run(
            cmd,
            input=payload,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=DOCKER_TIMEOUT_SECONDS,
        )
    except FileNotFoundError:
        return {
            "ok": False,
            "error_type": "environment",
            "message": "Docker is not installed or not available in PATH.",
            "line": 1,
        }
    except subprocess.TimeoutExpired:
        return {
            "ok": False,
            "error_type": "runtime",
            "message": "C++ tracer timed out (possible infinite loop).",
            "line": 1,
        }
    except Exception as exc:
        return {
            "ok": False,
            "error_type": "environment",
            "message": f"Failed to run C++ tracer: {exc}",
            "line": 1,
        }

    stdout = (proc.stdout or "").strip()
    stderr = (proc.stderr or "").strip()

    if not stdout:
        return {
            "ok": False,
            "error_type": "environment",
            "message": stderr or f"C++ tracer exited with code {proc.returncode}.",
            "line": 1,
        }

    for line in reversed(stdout.splitlines()):
        candidate = line.strip()
        if not candidate:
            continue
        try:
            parsed = json.loads(candidate)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            continue

    return {
        "ok": False,
        "error_type": "environment",
        "message": stderr or "Invalid JSON output from C++ tracer.",
        "line": 1,
    }
