"""Sandboxed process execution for the code judge.

The production boundary is bubblewrap (``bwrap``) running *inside* the backend
container.  Bubblewrap creates fresh user, PID, network, IPC, UTS and cgroup
namespaces, drops capabilities, makes the host filesystem read-only and exposes
only the submission directory.  Resource limits are applied by the shell wrapper
(CPU time, virtual memory, file size, process count and open files).

A plain ``process`` backend exists only for development and for test suites on
machines where user namespaces are unavailable.  It applies the same rlimits but
does **not** provide filesystem or network isolation, so it is never selected by
the ``auto`` backend.
"""

from __future__ import annotations

import logging
import math
import os
try:
    import resource
except ImportError:
    resource = None  # type: ignore[assignment]
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path

from modules.common.config import settings
from modules.common.error import NoSandbox

logger = logging.getLogger(__name__)

_READ_ONLY_BINDS = (
    "/usr",
    "/usr/local",
    "/lib",
    "/lib64",
    "/bin",
    "/sbin",
)
_READ_ONLY_FILE_BINDS = (
    "/etc/ld.so.cache",
    "/etc/ld.so.conf",
    "/etc/nsswitch.conf",
    "/etc/passwd",
    "/etc/group",
    "/etc/localtime",
)


@dataclass(frozen=True)
class SandboxResult:
    """Outcome of one sandboxed process execution."""

    returncode: int
    stdout: str
    stderr: str
    timed_out: bool
    output_exceeded: bool
    duration_ms: int
    max_rss_mb: float

    @property
    def succeeded(self) -> bool:
        return not self.timed_out and not self.output_exceeded and self.returncode == 0


class Sandbox:
    """Execute commands with namespace isolation and resource limits."""

    def __init__(self, backend: str | None = None) -> None:
        requested = (backend or settings.api_judge_backend).lower()
        self._backend = self._resolve_backend(requested)

    @property
    def backend(self) -> str:
        return self._backend

    @staticmethod
    def _resolve_backend(requested: str) -> str:
        if requested == "process":
            logger.warning(
                "Judge is using the unsandboxed 'process' backend. "
                "Use this only for local development or tests."
            )
            return "process"

        if requested in {"auto", "bubblewrap"}:
            if shutil.which("bwrap") and _bwrap_works():
                return "bubblewrap"
            if requested == "bubblewrap":
                raise NoSandbox(
                    "bubblewrap is not installed or user namespaces are unavailable"
                )
            raise NoSandbox(
                "No secure sandbox backend is available. Install bubblewrap and enable "
                "unprivileged user namespaces inside the backend container."
            )

        raise NoSandbox(f"Unknown judge backend: {requested}")

    def run(
        self,
        command: list[str],
        *,
        workdir: Path,
        stdin: bytes = b"",
        timeout: float,
        memory_mb: int,
        writable_dir: Path | None = None,
        pids: int | None = None,
    ) -> SandboxResult:
        """Run *command* with *stdin* and return a bounded result.

        ``command`` may reference the sandbox paths ``/w`` (read-only workdir)
        and ``/b`` (compiled binary directory).  The process backend rewrites
        those paths to the host paths.
        """
        timeout = max(0.1, float(timeout))
        memory_mb = max(32, int(memory_mb))
        pids = max(8, int(pids or settings.api_judge_pids))
        max_output_bytes = max(1024, settings.api_judge_max_output * 1024)
        file_limit_kb = max(64, (max_output_bytes // 1024) + 16)

        settings.api_judge_temp_dir.mkdir(parents=True, exist_ok=True)
        io_dir = Path(
            tempfile.mkdtemp(prefix="judge-io-", dir=settings.api_judge_temp_dir)
        )
        io_dir.chmod(0o700)
        in_path = io_dir / "in"
        out_path = io_dir / "out"
        err_path = io_dir / "err"
        in_path.write_bytes(stdin)
        out_path.touch()
        err_path.touch()

        try:
            started = time.monotonic()
            if self._backend == "bubblewrap":
                args = self._build_bwrap_args(
                    command=command,
                    workdir=workdir,
                    io_dir=io_dir,
                    writable_dir=writable_dir,
                    timeout=timeout,
                    memory_mb=memory_mb,
                    pids=pids,
                    file_limit_kb=file_limit_kb,
                )
                returncode, timed_out, wrapper_stderr = _spawn_and_wait(
                    args, cwd=None, timeout=timeout
                )
            elif os.name == "nt":
                rewritten = _rewrite_paths(
                    command, workdir, writable_dir, is_windows=True
                )
                if rewritten:
                    rewritten[0] = _resolve_windows_executable(rewritten[0])
                extra_bin_dirs = _windows_runtime_bin_dirs(rewritten)
                returncode, timed_out, wrapper_stderr = _spawn_and_wait_windows(
                    rewritten,
                    cwd=str(workdir),
                    timeout=timeout,
                    in_path=in_path,
                    out_path=out_path,
                    err_path=err_path,
                    env=_build_windows_env(extra_bin_dirs),
                )
            else:
                rewritten = _rewrite_paths(
                    command, workdir, writable_dir, is_windows=False
                )
                script = _limit_script(
                    timeout=timeout,
                    memory_mb=memory_mb,
                    pids=None,
                    file_limit_kb=file_limit_kb,
                    stdin_path=str(in_path),
                    stdout_path=str(out_path),
                    stderr_path=str(err_path),
                )
                args = ["/bin/sh", "-c", script, "judge", *rewritten]
                returncode, timed_out, wrapper_stderr = _spawn_and_wait(
                    args, cwd=str(workdir), timeout=timeout
                )
            duration_ms = int((time.monotonic() - started) * 1000)

            stdout_bytes = _read_limited(out_path, max_output_bytes)
            stderr_bytes = _read_limited(err_path, max_output_bytes)
            if wrapper_stderr:
                stderr_bytes = (
                    wrapper_stderr
                    + "\n"
                    + stderr_bytes.decode("utf-8", errors="replace")
                ).encode("utf-8")[: max_output_bytes + 1]
            output_exceeded = (
                out_path.stat().st_size > max_output_bytes
                or err_path.stat().st_size > max_output_bytes
            )
            max_rss_mb = (
                resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss / 1024.0
                if resource is not None
                else 0.0
            )

            return SandboxResult(
                returncode=returncode,
                stdout=stdout_bytes.decode("utf-8", errors="replace"),
                stderr=stderr_bytes.decode("utf-8", errors="replace"),
                timed_out=timed_out,
                output_exceeded=output_exceeded,
                duration_ms=duration_ms,
                max_rss_mb=round(max_rss_mb, 1),
            )
        finally:
            shutil.rmtree(io_dir, ignore_errors=True)

    def _build_bwrap_args(
        self,
        *,
        command: list[str],
        workdir: Path,
        io_dir: Path,
        writable_dir: Path | None,
        timeout: float,
        memory_mb: int,
        pids: int,
        file_limit_kb: int,
    ) -> list[str]:
        args = [
            "bwrap",
            "--unshare-all",
            "--unshare-user",
            "--die-with-parent",
            "--new-session",
            "--clearenv",
            "--hostname",
            "judge",
            "--cap-drop",
            "ALL",
            "--disable-userns",
            "--proc",
            "/proc",
            "--dev",
            "/dev",
            "--tmpfs",
            "/tmp",
            "--ro-bind",
            str(workdir),
            "/w",
            "--chdir",
            "/w",
            "--bind",
            str(io_dir),
            "/io",
        ]

        for path in _READ_ONLY_BINDS:
            if Path(path).exists():
                args.extend(["--ro-bind", path, path])
        for path in _READ_ONLY_FILE_BINDS:
            if Path(path).exists():
                args.extend(["--ro-bind", path, path])

        if writable_dir is not None and writable_dir.exists():
            args.extend(["--bind", str(writable_dir), "/b"])
        elif (workdir / "bin").exists():
            args.extend(["--ro-bind", str(workdir / "bin"), "/b"])

        args.extend(
            [
                "--setenv",
                "PATH",
                "/usr/local/bin:/usr/bin:/bin",
                "--setenv",
                "HOME",
                "/tmp",
                "--setenv",
                "TMPDIR",
                "/tmp",
                "--setenv",
                "LANG",
                "C.UTF-8",
                "--setenv",
                "LC_ALL",
                "C.UTF-8",
            ]
        )

        use_bash = Path("/bin/bash").exists()
        shell_bin = "/bin/bash" if use_bash else "/bin/sh"
        script = _limit_script(
            timeout=timeout,
            memory_mb=memory_mb,
            pids=pids,
            file_limit_kb=file_limit_kb,
            stdin_path="/io/in",
            stdout_path="/io/out",
            stderr_path="/io/err",
            use_bash=use_bash,
        )
        args.extend(["--", shell_bin, "-c", script, "judge", *command])
        return args


def _limit_script(
    *,
    timeout: float,
    memory_mb: int,
    pids: int | None,
    file_limit_kb: int,
    stdin_path: str,
    stdout_path: str,
    stderr_path: str,
    use_bash: bool = False,
) -> str:
    cpu_seconds = max(1, math.ceil(timeout))
    memory_kb = memory_mb * 1024
    if pids:
        nproc_limit = (
            f"ulimit -u {pids} 2>/dev/null || true; "
            if use_bash
            else f"ulimit -p {pids} 2>/dev/null || true; "
        )
    else:
        nproc_limit = ""
    return (
        f"ulimit -t {cpu_seconds} 2>/dev/null || true; "
        f"ulimit -v {memory_kb} 2>/dev/null || true; "
        f"ulimit -f {file_limit_kb} 2>/dev/null || true; "
        f"{nproc_limit}"
        "ulimit -n 64 2>/dev/null || true; "
        "ulimit -c 0 2>/dev/null || true; "
        f'exec "$@" < {stdin_path} > {stdout_path} 2> {stderr_path}'
    )


def _spawn_and_wait(
    args: list[str], *, cwd: str | None, timeout: float
) -> tuple[int, bool, str]:
    with tempfile.TemporaryFile() as wrapper_stderr:
        process = subprocess.Popen(
            [*_cpu_affinity_prefix(), *args],
            cwd=cwd,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=wrapper_stderr,
            start_new_session=True,
        )
        try:
            returncode = process.wait(timeout=timeout + 1.0)
            timed_out = False
        except subprocess.TimeoutExpired:
            _kill_process_group(process)
            returncode = -signal.SIGKILL
            timed_out = True

        wrapper_stderr.seek(0)
        error_text = wrapper_stderr.read(8192).decode("utf-8", errors="replace")
        return returncode, timed_out, error_text


def _cpu_affinity_prefix() -> list[str]:
    """Return a ``taskset`` prefix limiting the child to the configured CPUs.

    This is the per-evaluation CPU quota: compilation and execution inherit the
    affinity mask, so a submission cannot use more than ``api_judge_cpus``
    logical CPUs even when the container exposes more.  When ``taskset`` is not
    installed the container's cgroup quota remains the effective limit.
    """
    if not shutil.which("taskset"):
        return []
    try:
        allowed = sorted(os.sched_getaffinity(0))
    except (AttributeError, OSError):
        return []
    if not allowed:
        return []
    cpu_count = max(1, int(settings.api_judge_cpus))
    return ["taskset", "-c", ",".join(str(cpu) for cpu in allowed[:cpu_count])]


def _kill_process_group(process: subprocess.Popen[bytes]) -> None:
    try:
        os.killpg(os.getpgid(process.pid), signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        process.kill()
    try:
        process.wait(timeout=2)
    except subprocess.TimeoutExpired:
        logger.warning(
            "Sandbox process %s did not terminate after SIGKILL", process.pid
        )


def _read_limited(path: Path, limit: int) -> bytes:
    with path.open("rb") as handle:
        return handle.read(limit + 1)


def _resolve_windows_executable(exe: str) -> str:
    if not exe:
        return exe
    if Path(exe).is_file():
        return exe
    if exe in ("python3", "python"):
        return sys.executable
    resolved = shutil.which(exe)
    if resolved and "windowsapps" not in resolved.lower():
        return resolved
    return exe


def _windows_runtime_bin_dirs(command: list[str]) -> list[str]:
    dirs: list[str] = []
    if command:
        exe_path = Path(command[0])
        if exe_path.is_file():
            dirs.append(str(exe_path.parent))
    for compiler in ("g++", "gcc"):
        found = shutil.which(compiler)
        if found:
            parent = str(Path(found).parent)
            if parent not in dirs:
                dirs.append(parent)
    return dirs


def _build_windows_env(extra_bin_dirs: list[str] | None = None) -> dict[str, str]:
    env: dict[str, str] = {}
    for key in (
        "PATH",
        "PATHEXT",
        "SystemRoot",
        "WINDIR",
        "COMSPEC",
        "TEMP",
        "TMP",
        "USERPROFILE",
        "HOMEDRIVE",
        "HOMEPATH",
    ):
        val = os.environ.get(key)
        if val is not None:
            env[key] = val

    if extra_bin_dirs:
        existing_path = env.get("PATH", "")
        parts = [p for p in existing_path.split(os.pathsep) if p]
        prefix = [d for d in extra_bin_dirs if d and d not in parts]
        if prefix:
            env["PATH"] = os.pathsep.join(prefix + parts)
    return env


def _spawn_and_wait_windows(
    args: list[str],
    *,
    cwd: str | None,
    timeout: float,
    in_path: Path,
    out_path: Path,
    err_path: Path,
    env: dict[str, str],
) -> tuple[int, bool, str]:
    creationflags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    with (
        in_path.open("rb") as stdin_handle,
        out_path.open("wb") as stdout_handle,
        err_path.open("wb") as stderr_handle,
    ):
        process = subprocess.Popen(
            args,
            cwd=cwd,
            stdin=stdin_handle,
            stdout=stdout_handle,
            stderr=stderr_handle,
            env=env,
            creationflags=creationflags,
        )
        try:
            returncode = process.wait(timeout=timeout + 1.0)
            timed_out = False
        except subprocess.TimeoutExpired:
            try:
                process.kill()
            except OSError:
                pass
            try:
                process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                logger.warning(
                    "Windows sandbox process %s did not terminate after kill",
                    process.pid,
                )
            returncode = -9
            timed_out = True
    return returncode, timed_out, ""


def _rewrite_paths(
    command: list[str],
    workdir: Path,
    writable_dir: Path | None,
    *,
    is_windows: bool | None = None,
) -> list[str]:
    windows = (os.name == "nt") if is_windows is None else is_windows
    bin_path = writable_dir or (workdir / "bin")
    rewritten: list[str] = []
    for part in command:
        if part == "/w":
            rewritten.append(str(workdir))
        elif part.startswith("/w/"):
            rewritten.append(str(workdir / part[3:]))
        elif part == "/b":
            rewritten.append(str(bin_path))
        elif part.startswith("/b/"):
            rel = part[3:]
            if windows and rel == "a":
                rel = "a.exe"
            rewritten.append(str(bin_path / rel))
        else:
            rewritten.append(part)
    return rewritten


def _bwrap_works() -> bool:
    """Return True when bubblewrap can create the namespaces we need."""
    try:
        result = subprocess.run(
            [
                "bwrap",
                "--unshare-all",
                "--die-with-parent",
                "--ro-bind",
                "/",
                "/",
                "--",
                "/bin/true",
            ],
            capture_output=True,
            timeout=3,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return result.returncode == 0


__all__ = ["Sandbox", "SandboxResult"]
