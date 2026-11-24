from enum import Enum

from pydantic import BaseModel


class Verdict(str, Enum):
    AC = "AC"
    WA = "WA"
    TLE = "TLE"
    CE = "CE"
    RE = "RE"


class CodeJudgeResponse(BaseModel):
    verdict: Verdict
    message: str = ""
