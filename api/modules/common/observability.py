"""Logging, request correlation and exception handling helpers."""

from __future__ import annotations

import logging
import uuid
from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.base import BaseHTTPMiddleware

from modules.common.config import settings
from modules.common.error import AppException
from modules.common.response import error_response

logger = logging.getLogger(__name__)


def configure_logging() -> None:
    """Configure process logging once, using the level from settings."""
    level = getattr(logging, settings.api_log_level.upper(), logging.INFO)
    logging.basicConfig(
        level=level,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    # Keep noisy third-party libraries at warning level unless explicitly debugging.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)


class RequestContextMiddleware(BaseHTTPMiddleware):
    """Attach a request id and log request completion without leaking bodies."""

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        request_id = request.headers.get("x-request-id") or uuid.uuid4().hex
        request.state.request_id = request_id
        try:
            response = await call_next(request)
        except Exception:
            logger.exception(
                "Unhandled error request_id=%s method=%s path=%s",
                request_id,
                request.method,
                request.url.path,
            )
            raise
        response.headers["x-request-id"] = request_id
        logger.info(
            "request_id=%s method=%s path=%s status=%s",
            request_id,
            request.method,
            request.url.path,
            response.status_code,
        )
        return response


def register_exception_handlers(app: FastAPI) -> None:
    """Register consistent JSON error handlers on the FastAPI application."""

    @app.exception_handler(AppException)
    async def _app_exception_handler(_: Request, exc: AppException) -> Response:
        return error_response(message=str(exc.detail), status_code=exc.status_code)

    @app.exception_handler(StarletteHTTPException)
    async def _http_exception_handler(
        _: Request, exc: StarletteHTTPException
    ) -> Response:
        message = exc.detail if isinstance(exc.detail, str) else "Request failed"
        return error_response(message=message, status_code=exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def _validation_exception_handler(
        _: Request, exc: RequestValidationError
    ) -> Response:
        return error_response(
            message="Request validation failed",
            status_code=422,
            details=exc.errors(),
        )

    @app.exception_handler(Exception)
    async def _unhandled_exception_handler(
        request: Request, exc: Exception
    ) -> Response:
        request_id = getattr(request.state, "request_id", None)
        logger.exception(
            "Unhandled exception request_id=%s path=%s", request_id, request.url.path
        )
        return error_response(
            message="Internal server error",
            status_code=500,
            details={"requestId": request_id},
        )


__all__ = [
    "RequestContextMiddleware",
    "configure_logging",
    "register_exception_handlers",
]
