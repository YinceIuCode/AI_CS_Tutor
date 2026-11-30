"""Application exception hierarchy shared by API and service layers."""

from __future__ import annotations

from fastapi import HTTPException, status


class AppException(HTTPException):
    """Base class for expected application errors that map to HTTP responses."""

    def __init__(
        self, detail: str, status_code: int = status.HTTP_400_BAD_REQUEST
    ) -> None:
        super().__init__(status_code=status_code, detail=detail)


class UnauthorizedException(AppException):
    def __init__(self, detail: str = "Invalid credentials or session expired") -> None:
        super().__init__(detail=detail, status_code=status.HTTP_401_UNAUTHORIZED)


class ForbiddenException(AppException):
    def __init__(
        self, detail: str = "You are not allowed to perform this action"
    ) -> None:
        super().__init__(detail=detail, status_code=status.HTTP_403_FORBIDDEN)


class NotFoundException(AppException):
    def __init__(self, detail: str = "Resource not found") -> None:
        super().__init__(detail=detail, status_code=status.HTTP_404_NOT_FOUND)


class ConflictException(AppException):
    def __init__(self, detail: str = "Resource already exists") -> None:
        super().__init__(detail=detail, status_code=status.HTTP_409_CONFLICT)


class ServiceUnavailableException(AppException):
    def __init__(self, detail: str = "Service temporarily unavailable") -> None:
        super().__init__(detail=detail, status_code=status.HTTP_503_SERVICE_UNAVAILABLE)


class ConfigurationError(RuntimeError):
    """Raised when a required configuration value is missing or invalid."""


class CodeJudgeError(Exception):
    """Base class for judge / sandbox failures."""


class NoSandbox(CodeJudgeError):
    """Raised when no secure execution backend is available."""


class NoCodeJudge(CodeJudgeError):
    """Raised when all judge workers are busy."""


class NoTestFound(CodeJudgeError):
    """Raised when a task has no usable test cases."""


class NoSubmission(CodeJudgeError):
    """Raised when the submitted source is empty or malformed."""


class UnsupportedLanguage(CodeJudgeError):
    """Raised when the requested language is not supported."""


class DocumentIngestionError(Exception):
    """Base class for PDF ingestion failures."""


class InvalidDocumentError(DocumentIngestionError):
    """Raised when an uploaded file is not a valid PDF."""


class OcrUnavailableError(DocumentIngestionError):
    """Raised when OCR is required but no OCR engine is available."""
