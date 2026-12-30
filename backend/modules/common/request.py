from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator


class _RequestModel(BaseModel):
    model_config = ConfigDict(extra="ignore")


class LoginRequest(_RequestModel):
    email: str = Field(..., examples=["student@offbyone.demo"])
    password: str = Field(..., min_length=1, max_length=256)


class SignupRequest(_RequestModel):
    fullName: str = Field(..., min_length=1, max_length=200)
    email: str = Field(..., examples=["student@offbyone.demo"])
    password: str = Field(..., min_length=8, max_length=256)
    confirmPassword: str | None = Field(default=None, max_length=256)
    policy_accepted: bool = Field(default=False)
    policy_version: str | None = Field(default="v1.0", max_length=32)


class RefreshRequest(_RequestModel):
    refreshToken: str | None = None


class VerifyOtpRequest(_RequestModel):
    email: str = Field(..., min_length=3, max_length=255)
    otp: str = Field(..., min_length=6, max_length=6)


class ResendOtpRequest(_RequestModel):
    email: str = Field(..., min_length=3, max_length=255)
    purpose: str = Field(default="signup", max_length=16)


class ForgotPasswordRequest(_RequestModel):
    email: str = Field(..., min_length=3, max_length=255)


class ResetPasswordRequest(_RequestModel):
    email: str = Field(..., min_length=3, max_length=255)
    otp: str = Field(..., min_length=6, max_length=6)
    newPassword: str = Field(..., min_length=8, max_length=256)
    confirmPassword: str | None = Field(default=None, max_length=256)


class ExerciseRunRequest(_RequestModel):
    taskId: str = Field(..., min_length=1, max_length=200)
    code: str = Field(..., min_length=1, max_length=64 * 1024)
    language: str = Field(default="C++", max_length=32)
    problemId: str | None = Field(default=None, max_length=100)


class ExerciseSubmissionRequest(_RequestModel):
    taskId: str = Field(..., min_length=1, max_length=200)
    code: str = Field(..., min_length=1, max_length=64 * 1024)
    language: str = Field(default="C++", max_length=32)
    problemId: str | None = Field(default=None, max_length=100)
    nodeMetrics: dict[str, Any] | None = None


class CodeRunRequest(_RequestModel):
    taskId: str = Field(..., min_length=1, max_length=200)
    code: str = Field(..., min_length=1, max_length=64 * 1024)
    language: str = Field(default="C++", max_length=32)


class CodeSubmitRequest(_RequestModel):
    taskId: str = Field(..., min_length=1, max_length=200)
    code: str = Field(..., min_length=1, max_length=64 * 1024)
    language: str = Field(default="C++", max_length=32)


class QuizAttemptRequest(_RequestModel):
    selectedOption: str = Field(..., min_length=1, max_length=16)


class QuizEvaluateRequest(_RequestModel):
    taskId: str = Field(..., min_length=1, max_length=200)
    selectedOption: str | None = Field(default=None, max_length=16)
    questionIndex: int | None = None
    answers: dict[str, str | None] | list[str | None] | None = None
    nodeMetrics: dict[str, Any] | None = None


class TutorGuidanceRequest(_RequestModel):
    nodeId: str | None = Field(default=None, max_length=200)
    studentCode: str = Field(default="", max_length=64 * 1024)
    studentMessage: str = Field(..., min_length=1, max_length=8000)
    errorLog: str | None = Field(default=None, max_length=8000)


class TutorChatRequest(_RequestModel):
    nodeId: str | None = Field(default="avl-tree", max_length=200)
    taskId: str = Field(..., min_length=1, max_length=200)
    studentCode: str | None = Field(default="", max_length=64 * 1024)
    studentMessage: str = Field(..., min_length=1, max_length=8000)
    errorLog: str | None = Field(default=None, max_length=8000)


class SaveDraftRequest(_RequestModel):
    taskId: str = Field(..., min_length=1, max_length=200)
    code: str = Field(..., max_length=64 * 1024)
    language: str = Field(default="C++", max_length=32)


class UpdateProgressRequest(_RequestModel):
    completedTasks: dict[str, bool] | None = None
    quizAnswers: dict[str, Any] | None = None
    codeDrafts: dict[str, Any] | None = None
    hintsRemaining: dict[str, int] | None = None
    roadmapFlowState: str | None = Field(default=None, max_length=32)
    fileName: str | None = Field(default=None, max_length=255)
    fileSize: str | None = Field(default=None, max_length=64)
    accountType: str | None = Field(default=None, max_length=32)
    nodeMetrics: dict[str, Any] | None = None

    @field_validator("hintsRemaining")
    @classmethod
    def _validate_hints(cls, value: dict[str, int] | None) -> dict[str, int] | None:
        if value is None:
            return None
        cleaned: dict[str, int] = {}
        for key, hint_count in value.items():
            if hint_count < 0:
                raise ValueError("hintsRemaining values must be non-negative")
            cleaned[str(key)] = hint_count
        return cleaned

    @field_validator("roadmapFlowState")
    @classmethod
    def _validate_flow_state(cls, value: str | None) -> str | None:
        if value is None:
            return None
        allowed = {"empty", "loading", "ready", "populated"}
        if value not in allowed:
            raise ValueError(f"roadmapFlowState must be one of {sorted(allowed)}")
        return value
