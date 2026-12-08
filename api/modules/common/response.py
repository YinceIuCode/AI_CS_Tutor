from __future__ import annotations

from enum import Enum
from typing import Any

from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict


class PublicUserDTO(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    email: str
    fullName: str
    role: str = "student"
    accountType: str = "registered"


class UserProgressDTO(BaseModel):
    model_config = ConfigDict(extra="ignore")

    userId: str
    completedTasks: dict[str, Any] = {}
    quizAnswers: dict[str, Any] = {}
    codeDrafts: dict[str, Any] = {}
    hintsRemaining: dict[str, int] = {}
    roadmapFlowState: str | None = None
    updatedAt: str | None = None


class TaskDetailDTO(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    nodeId: str | None = None
    title: str
    type: str
    description: str | None = None
    markdownContent: str | None = None
    content: str | None = None
    slideReference: str | None = None
    keyTakeaways: list[str] | None = None
    estimatedMinutes: int | None = None
    question: str | None = None
    questions: list[dict[str, Any]] | None = None
    options: list[dict[str, Any]] | None = None
    problemStatement: str | None = None
    constraints: list[str] | dict[str, Any] | None = None
    starterCode: str | None = None
    language: str | None = None
    testCases: list[dict[str, Any]] | None = None
    hints: list[str] | None = None


def success_response(
    data: Any = None,
    message: str = "Success",
    status_code: int = 200,
) -> JSONResponse:
    content: dict[str, Any] = {"success": True, "message": message}
    if data is not None:
        if isinstance(data, BaseModel):
            content.update(data.model_dump(exclude_none=True))
        elif isinstance(data, dict):
            content.update(data)
        else:
            content["data"] = data
    return JSONResponse(status_code=status_code, content=jsonable_encoder(content))


def error_response(
    message: str = "Error occurred",
    status_code: int = 400,
    details: Any | None = None,
) -> JSONResponse:
    content: dict[str, Any] = {"success": False, "message": message}
    if details is not None:
        content["details"] = details
    return JSONResponse(status_code=status_code, content=jsonable_encoder(content))


class Verdict(str, Enum):
    AC = "AC"
    WA = "WA"
    TLE = "TLE"
    MLE = "MLE"
    CE = "CE"
    RE = "RE"
    CONSTRAINT_VIOLATION = "CONSTRAINT_VIOLATION"


class CodeJudgeResponse(BaseModel):
    verdict: Verdict
    message: str = ""


__all__ = [
    "CodeJudgeResponse",
    "PublicUserDTO",
    "TaskDetailDTO",
    "UserProgressDTO",
    "Verdict",
    "error_response",
    "success_response",
]
