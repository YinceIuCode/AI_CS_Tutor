import json
import os
import re
import subprocess
import sys

SOURCE_PATH = "/tmp/main.cpp"
BINARY_PATH = "/tmp/prog"
STDIN_PATH = "/tmp/in.txt"
STDOUT_PATH = "/tmp/out.txt"
STDERR_PATH = "/tmp/err.txt"
TRACE_PATH = "/tmp/trace_output.json"

COMPILE_TIMEOUT = 10
GDB_TIMEOUT = 8


def extract_error_line(stderr_text: str) -> int:
    match = re.search(r"/tmp/main\.cpp:(\d+):", stderr_text)
    if match:
        return int(match.group(1))
    return 1


def clean_compiler_error(stderr_text: str) -> str:
    cleaned = stderr_text.replace("/tmp/main.cpp", "main.cpp").strip()
    lines = [line for line in cleaned.splitlines() if line.strip()]
    return "\n".join(lines[:12]) if lines else "Compilation failed."


def main() -> None:
    raw_input = sys.stdin.read()
    try:
        payload = json.loads(raw_input) if raw_input.strip() else {}
    except json.JSONDecodeError:
        print(
            json.dumps(
                {
                    "ok": False,
                    "error_type": "environment",
                    "message": "Invalid JSON payload.",
                    "line": 1,
                }
            )
        )
        return

    code = str(payload.get("code") or "")
    stdin_data = str(payload.get("stdin") or "")

    with open(SOURCE_PATH, "w", encoding="utf-8") as f:
        f.write(code)
    with open(STDIN_PATH, "w", encoding="utf-8") as f:
        f.write(stdin_data)
    for path in (STDOUT_PATH, STDERR_PATH, TRACE_PATH):
        if os.path.exists(path):
            os.remove(path)

    try:
        compile_proc = subprocess.run(
            [
                "g++",
                "-std=c++17",
                "-g",
                "-O0",
                "-fno-omit-frame-pointer",
                SOURCE_PATH,
                "-o",
                BINARY_PATH,
            ],
            capture_output=True,
            text=True,
            timeout=COMPILE_TIMEOUT,
        )
    except subprocess.TimeoutExpired:
        print(
            json.dumps(
                {
                    "ok": False,
                    "error_type": "compile",
                    "message": "Compilation timed out.",
                    "line": 1,
                }
            )
        )
        return

    if compile_proc.returncode != 0:
        err_text = compile_proc.stderr or compile_proc.stdout or "Compilation failed."
        print(
            json.dumps(
                {
                    "ok": False,
                    "error_type": "compile",
                    "message": clean_compiler_error(err_text),
                    "line": extract_error_line(err_text),
                }
            )
        )
        return

    try:
        gdb_proc = subprocess.run(
            [
                "gdb",
                "--batch",
                "-nx",
                "-ex",
                "source /opt/tracer/gdb_tracer.py",
                BINARY_PATH,
            ],
            capture_output=True,
            text=True,
            timeout=GDB_TIMEOUT,
        )
    except subprocess.TimeoutExpired:
        if os.path.exists(TRACE_PATH):
            try:
                with open(TRACE_PATH, "r", encoding="utf-8") as f:
                    partial = json.load(f)
                partial["runtime_error"] = "Execution timed out (possible infinite loop)."
                print(json.dumps(partial))
                return
            except Exception:
                pass
        print(
            json.dumps(
                {
                    "ok": False,
                    "error_type": "runtime",
                    "message": "Execution timed out (possible infinite loop).",
                    "line": 1,
                }
            )
        )
        return

    if not os.path.exists(TRACE_PATH):
        err_msg = (gdb_proc.stderr or gdb_proc.stdout or "").strip()
        print(
            json.dumps(
                {
                    "ok": False,
                    "error_type": "environment",
                    "message": err_msg or "GDB tracer did not produce output.",
                    "line": 1,
                }
            )
        )
        return

    try:
        with open(TRACE_PATH, "r", encoding="utf-8") as f:
            result = json.load(f)
    except Exception as exc:
        print(
            json.dumps(
                {
                    "ok": False,
                    "error_type": "environment",
                    "message": f"Failed to read trace output: {exc}",
                    "line": 1,
                }
            )
        )
        return

    print(json.dumps(result))


if __name__ == "__main__":
    main()
