"""Shared authentication response helpers used by login and signup routers."""

from __future__ import annotations

import logging
from typing import Any

from fastapi import Response, status
from fastapi.responses import JSONResponse

from modules.common.config import settings
from modules.common.error import ConfigurationError
from modules.common.response import error_response
from services.database import (
    DatabaseError,
    DatabaseUnavailableError,
)

logger = logging.getLogger(__name__)


def handle_database_error(exc: DatabaseError, action: str) -> JSONResponse:
    """Translate DAL exceptions into consistent HTTP error responses."""
    if isinstance(exc, DatabaseUnavailableError):
        return error_response(
            message="Database service is currently unavailable. Please try again later.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    logger.exception("Database error during %s", action)
    return error_response(
        message="A database error occurred. Please try again later.",
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


def handle_configuration_error(exc: ConfigurationError) -> JSONResponse:
    """Return a 503 when authentication is not configured on the server."""
    logger.error("Authentication configuration error: %s", exc)
    return error_response(
        message="Authentication is not configured on this server.",
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
    )


def set_auth_cookies(
    response: Response,
    access_token: str,
    refresh_token: str | None = None,
) -> None:
    """Attach HttpOnly authentication cookies using configured security flags."""
    secure = settings.api_cookie_secure or settings.api_cookie_samesite == "none"
    cookie_kwargs: dict[str, Any] = {
        "httponly": True,
        "samesite": settings.api_cookie_samesite,
        "secure": secure,
        "path": "/",
    }
    if settings.api_cookie_domain:
        cookie_kwargs["domain"] = settings.api_cookie_domain

    if refresh_token is not None:
        response.set_cookie(
            key="refreshToken",
            value=refresh_token,
            max_age=settings.api_refresh_token_ttl_seconds,
            **cookie_kwargs,
        )
    response.set_cookie(
        key="accessToken",
        value=access_token,
        max_age=settings.api_access_token_ttl_seconds,
        **cookie_kwargs,
    )


def clear_auth_cookies(response: Response) -> None:
    """Delete every supported authentication cookie name."""
    for key in ("refreshToken", "refresh_token", "accessToken", "access_token"):
        response.delete_cookie(key=key, path="/", domain=settings.api_cookie_domain)


def build_user_payload(
    user_id: str,
    email: str | None,
    full_name: str | None,
    role: str,
    account_type: str,
    hint_tokens: int | None = None,
    roadmap_onboarding_completed: bool = False,
    workspace_onboarding_completed: bool = False,
) -> dict[str, Any]:
    """Build the camelCase user payload expected by the frontend."""
    roadmap_done = bool(roadmap_onboarding_completed)
    workspace_done = bool(workspace_onboarding_completed)
    payload: dict[str, Any] = {
        "id": user_id,
        "email": email,
        "fullName": full_name,
        "role": role,
        "accountType": account_type,
        "roadmapOnboardingCompleted": roadmap_done,
        "workspaceOnboardingCompleted": workspace_done,
        "roadmap_onboarding_completed": roadmap_done,
        "workspace_onboarding_completed": workspace_done,
    }
    if hint_tokens is not None:
        safe_tokens = max(0, int(hint_tokens))
        payload["hintTokens"] = safe_tokens
        payload["hint_tokens"] = safe_tokens
    return payload
