"""FastAPI authentication and authorization dependencies."""

from __future__ import annotations

from collections.abc import Callable
from typing import Annotated, Any

from fastapi import Depends, Request

from modules.authenticate.security import verify_token
from modules.common.error import ForbiddenException, UnauthorizedException


def _extract_token(request: Request) -> str | None:
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        if token:
            return token

    return request.cookies.get("accessToken") or request.cookies.get("access_token")


def _payload_to_user(payload: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": payload.get("sub"),
        "email": payload.get("email"),
        "role": payload.get("role", "student"),
        "accountType": payload.get("accountType", "registered"),
    }


def get_current_user(request: Request) -> dict[str, Any]:
    """Resolve and validate the current user from a bearer token or cookie."""
    token = _extract_token(request)
    if not token:
        raise UnauthorizedException(
            "Authentication required. Missing token.",
        )

    payload = verify_token(token, expected_type="access")
    if not payload:
        raise UnauthorizedException("Invalid or expired access token.")

    user = _payload_to_user(payload)
    if not user["id"]:
        raise UnauthorizedException("Access token does not contain a user id.")
    return user


def get_optional_current_user(request: Request) -> dict[str, Any] | None:
    """Return the current user when a valid token is supplied, otherwise ``None``.

    An explicitly supplied but invalid token is rejected rather than silently
    treated as an anonymous request.
    """
    token = _extract_token(request)
    if not token:
        return None

    payload = verify_token(token, expected_type="access")
    if not payload:
        raise UnauthorizedException("Invalid or expired access token.")
    return _payload_to_user(payload)


def require_role(*allowed_roles: str) -> Callable[[dict[str, Any]], dict[str, Any]]:
    """Build a dependency that requires one of the supplied roles."""

    def role_checker(
        current_user: Annotated[dict[str, Any], Depends(get_current_user)],
    ) -> dict[str, Any]:
        if current_user.get("role") not in allowed_roles:
            raise ForbiddenException(
                f"Access denied. Requires one of roles: {list(allowed_roles)}"
            )
        return current_user

    return role_checker


def require_self_or_admin(user_id: str, current_user: dict[str, Any]) -> None:
    """Ensure the caller owns the resource or is an administrator."""
    if current_user.get("role") == "admin":
        return
    if current_user.get("id") != user_id:
        raise ForbiddenException("You may only access your own resources.")


def ensure_authenticated(user: dict[str, Any] | None) -> dict[str, Any]:
    """Convert an optional user into a required user or raise 401."""
    if user is None:
        raise UnauthorizedException("Authentication required.")
    return user


__all__ = [
    "UnauthorizedException",
    "ensure_authenticated",
    "get_current_user",
    "get_optional_current_user",
    "require_role",
    "require_self_or_admin",
]
