from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    supabase_url: str = ""
    supabase_key: str = ""

    api_judge_time_limit: float = 2.0
    api_judge_compile_time_limit: float = 10.0
    api_judge_setup_time_limit: float = 120.0
    api_judge_max_output_kb: int = 1024
    api_judge_vcpus: int = 1
    api_judge_workers: int = 4
    api_judge_image: str = ""

    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )


settings: Settings = Settings()


class JudgeError(Exception):
    pass


class NoSandbox(JudgeError):
    pass


class NoCodeJudge(JudgeError):
    pass


class NoTestFound(JudgeError):
    pass


class NoSubmission(JudgeError):
    pass


class UnsupportedLanguage(JudgeError):
    pass


from enum import Enum

from pydantic import BaseModel


class Verdict(str, Enum):
    AC = "AC"
    WA = "WA"
    TLE = "TLE"
    CE = "CE"
    RE = "RE"


class JudgeResponse(BaseModel):
    verdict: Verdict
    message: str = ""


import asyncio
from datetime import timedelta
from pathlib import Path

from dotenv import load_dotenv
from vercel import sandbox
from vercel.sandbox import SandboxResources

# from modules.common.config import settings
# from modules.common.error import (
#     JudgeError,
#     NoCodeJudge,
#     NoSubmission,
#     NoTestFound,
#     UnsupportedLanguage,
# )
# from modules.common.response import JudgeResponse, Verdict

load_dotenv(".env.local")

FILE = {"python": "main.py", "c": "main.c", "cpp": "main.cpp"}
_slots = asyncio.Semaphore(settings.api_judge_workers)


class Judge:
    async def test(self, input_file, output_file, source, lang):
        if lang not in FILE:
            raise UnsupportedLanguage(lang)
        if not source.strip():
            raise NoSubmission("empty source code")
        if not Path(input_file).is_file() or not Path(output_file).is_file():
            raise NoTestFound(f"{input_file}, {output_file}")
        stdin = Path(input_file).read_text()
        expected = Path(output_file).read_bytes()
        if _slots.locked():
            raise NoCodeJudge("all judges are busy")
        async with _slots:
            try:
                async with sandbox.create_sandbox(**self._options()) as box:
                    await box.fs.write_text(FILE[lang], source)
                    await box.fs.write_text("in", stdin)
                    run = {
                        "python": self.test_python,
                        "c": self.test_c,
                        "cpp": self.test_cpp,
                    }[lang]
                    return await run(box, expected)
            except JudgeError:
                raise
            except Exception as e:
                raise NoCodeJudge(f"sandbox failed: {e}") from e

    async def test_python(self, box, expected):
        return await self._run(box, "python3 main.py", expected)

    async def test_c(self, box, expected):
        await self._setup(box, "gcc")
        return await self._compile(box, "gcc -O2 main.c -o a -lm") or await self._run(
            box, "./a", expected
        )

    async def test_cpp(self, box, expected):
        await self._setup(box, "g++")
        return await self._compile(box, "g++ -O2 main.cpp -o a") or await self._run(
            box, "./a", expected
        )

    async def _setup(self, box, cc):
        r = await self._sh(
            box,
            f"command -v {cc} >/dev/null || timeout {settings.api_judge_setup_time_limit} sudo dnf install -y gcc gcc-c++",
        )
        if r.exit_code:
            raise NoCodeJudge(f"{cc} is not available in the sandbox")

    async def _compile(self, box, cmd):
        limit = settings.api_judge_compile_time_limit
        r = await self._sh(box, f"timeout -k 1 {limit} {cmd}")
        if r.exit_code == 124:
            return JudgeResponse(verdict=Verdict.CE, message="compile timed out")
        if r.exit_code:
            return JudgeResponse(
                verdict=Verdict.CE, message=r.stderr.decode(errors="replace")[:2000]
            )

    async def _run(self, box, prog, expected):
        limit = settings.api_judge_max_output_kb * 1024
        r = await self._sh(
            box,
            f"timeout -k 1 {settings.api_judge_time_limit} {prog} < in > out 2>/dev/null; "
            f"c=$?; head -c {limit + 1} out; exit $c",
        )
        if r.exit_code == 124:
            return JudgeResponse(verdict=Verdict.TLE)
        if r.exit_code:
            return JudgeResponse(verdict=Verdict.RE)
        if len(r.stdout) > limit:
            return JudgeResponse(verdict=Verdict.WA, message="output too large")
        ok = r.stdout.split() == expected.split()
        return JudgeResponse(verdict=Verdict.AC if ok else Verdict.WA)

    def _sh(self, box, script):
        return box.run_command("sh", ["-c", script], capture_output=True, check=False)

    def _options(self):
        s = settings
        total = (
            s.api_judge_setup_time_limit
            + s.api_judge_compile_time_limit
            + s.api_judge_time_limit
            + 30
        )
        o = {
            "execution_time_limit": timedelta(seconds=total),
            "resources": SandboxResources(
                vcpus=s.api_judge_vcpus, memory=s.api_judge_vcpus * 2048
            ),
        }
        if s.api_judge_image:
            o["image"] = s.api_judge_image
        return o
