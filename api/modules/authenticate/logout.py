"""Logout endpoint."""

from __future__ import annotations

from fastapi import APIRouter, status

from modules.authenticate.service import clear_auth_cookies
from modules.common.response import success_response

router = APIRouter(prefix="/authenticate", tags=["Authentication"])


@router.delete("/sessions/current")
def logout():
    """Clear authentication cookies and let the client discard its session."""
    response = success_response(
        data=None,
        message="Logged out successfully.",
        status_code=status.HTTP_200_OK,
    )
    clear_auth_cookies(response)
    return response


legacy_router = APIRouter(prefix="/api/auth", tags=["Authentication"])
legacy_router.add_api_route("/logout", logout, methods=["POST"])
