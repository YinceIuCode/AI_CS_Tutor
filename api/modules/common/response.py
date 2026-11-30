"""Consistent JSON response helpers and shared response models."""

from __future__ import annotations

from enum import Enum
from typing import Any

from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from pydantic import BaseModel


def success_response(
    data: Any = None,
    message: str = "Success",
    status_code: int = 200,
) -> JSONResponse:
    """Build the standard success envelope.

    Mapping payloads are merged at the top level to preserve the existing API
    contract used by the frontend; non-mapping payloads are wrapped in ``data``.
    """
    content: dict[str, Any] = {"success": True, "message": message}
    if data is not None:
        if isinstance(data, dict):
            content.update(data)
        else:
            content["data"] = data
    return JSONResponse(status_code=status_code, content=jsonable_encoder(content))


def error_response(
    message: str = "Error occurred",
    status_code: int = 400,
    details: Any | None = None,
) -> JSONResponse:
    """Build the standard error envelope."""
    content: dict[str, Any] = {"success": False, "message": message}
    if details is not None:
        content["details"] = details
    return JSONResponse(status_code=status_code, content=jsonable_encoder(content))


class Verdict(str, Enum):
    """Judge verdicts shared by the API and the evaluation engine."""

    AC = "AC"
    WA = "WA"
    TLE = "TLE"
    MLE = "MLE"
    CE = "CE"
    RE = "RE"


class CodeJudgeResponse(BaseModel):
    verdict: Verdict
    message: str = ""


__all__ = ["CodeJudgeResponse", "Verdict", "error_response", "success_response"]
