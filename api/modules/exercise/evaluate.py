import shutil
import subprocess
import tempfile
import threading
import uuid
from pathlib import Path

from modules.common.config import settings
from modules.common.error import (
    NoCodeJudge,
    NoDocker,
    NoSubmission,
    NoTestFound,
    UnsupportedLanguage,
)
from modules.common.response import CodeJudgeResponse, Verdict

EXT = {"python": "py", "c": "c", "cpp": "cpp"}
_slots = threading.BoundedSemaphore(settings.api_judge_workers)


class Judge:
    def test(self, input_file, output_file, source, lang):
        if lang not in EXT:
            raise UnsupportedLanguage(lang)

        if not source.strip():
            raise NoSubmission("empty source code")

        if not Path(input_file).is_file() or not Path(output_file).is_file():
            raise NoTestFound(f"{input_file}, {output_file}")

        self._check()

        if not _slots.acquire(blocking=False):
            raise NoCodeJudge("all judges are busy")

        try:
            with tempfile.TemporaryDirectory() as tmp:
                d = Path(tmp)
                d.chmod(0o755)
                (d / "bin").mkdir()
                (d / "bin").chmod(0o777)
                (d / f"main.{EXT[lang]}").write_text(source)
                shutil.copyfile(input_file, d / "in")
                run = {
                    "python": self.test_python,
                    "c": self.test_c,
                    "cpp": self.test_cpp,
                }[lang]
                return run(d, Path(output_file).read_bytes())
        finally:
            _slots.release()

    def test_python(self, d, expected):
        return self._run(d, "python3 /w/main.py", expected)

    def test_c(self, d, expected):
        return self._compile(
            d, "gcc -O2 -fmax-errors=10 /w/main.c -o /b/a -lm"
        ) or self._run(d, "/b/a", expected)

    def test_cpp(self, d, expected):
        return self._compile(
            d, "g++ -O2 -fmax-errors=10 /w/main.cpp -o /b/a"
        ) or self._run(d, "/b/a", expected)

    def _compile(self, d, cmd):
        limit = settings.api_judge_compile_time_limit
        p = self._docker(
            ["-v", f"{d}:/w:ro", "-v", f"{d / 'bin'}:/b"],
            f"timeout -k 1 {limit} {cmd}",
            limit,
        )
        if p is None or p.returncode == 124:
            return CodeJudgeResponse(verdict=Verdict.CE, message="compile timed out")
        if p.returncode:
            return CodeJudgeResponse(
                verdict=Verdict.CE, message=p.stderr.decode(errors="replace")[:2000]
            )

    def _run(self, d, prog, expected):
        limit = settings.api_judge_max_output * 1024
        cmd = (
            f"timeout -k 1 {settings.api_judge_time_limit} {prog} < /w/in > /o/out 2>/dev/null; "
            f"c=$?; head -c {limit + 1} /o/out; exit $c"
        )
        p = self._docker(
            [
                "-v",
                f"{d}:/w:ro",
                "-v",
                f"{d / 'bin'}:/b:ro",
                "--tmpfs",
                f"/o:size={limit + 4096}",
            ],
            cmd,
            settings.api_judge_time_limit,
        )

        if p is None or p.returncode == 124:
            return CodeJudgeResponse(verdict=Verdict.TLE)

        if p.returncode:
            return CodeJudgeResponse(verdict=Verdict.RE)

        if len(p.stdout) > limit:
            return CodeJudgeResponse(verdict=Verdict.WA, message="output too large")

        ok = p.stdout.split() == expected.split()

        return CodeJudgeResponse(verdict=Verdict.AC if ok else Verdict.WA)

    def _docker(self, extra, cmd, limit):
        name = f"judge-{uuid.uuid4().hex}"
        mem = f"{settings.api_judge_memory}m"
        args = [
            "docker",
            "run",
            "--rm",
            "--name",
            name,
            "--network",
            "none",
            "--read-only",
            "--tmpfs",
            "/tmp",
            "--cap-drop",
            "ALL",
            "--security-opt",
            "no-new-privileges",
            "--user",
            "65534",
            "--memory",
            mem,
            "--memory-swap",
            mem,
            "--cpus",
            str(settings.api_judge_cpus),
            "--pids-limit",
            str(settings.api_judge_pids),
            *extra,
            settings.api_judge_image,
            "sh",
            "-c",
            cmd,
        ]

        try:
            return subprocess.run(
                args,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                timeout=limit + 5,
                check=False,
            )

        except subprocess.TimeoutExpired:
            subprocess.run(
                ["docker", "rm", "-f", name], capture_output=True, check=False
            )

    def _check(self):
        try:
            p = subprocess.run(
                ["docker", "image", "inspect", settings.api_judge_image],
                capture_output=True,
                timeout=10,
                check=False,
            )

        except FileNotFoundError:
            raise NoDocker("docker is not installed")

        except subprocess.TimeoutExpired:
            raise NoDocker("docker is not responding")

        if p.returncode:
            raise NoCodeJudge(
                f"image '{settings.api_judge_image}' not found or docker is not running"
            )
