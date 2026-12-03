from __future__ import annotations

from typing import Any

from fastapi import HTTPException, Request

from modules.authenticate.deps import (
    get_current_user,
    require_role,
    require_self_or_admin,
)
from modules.common.error import UnauthorizedException


def get_optional_current_user(request: Request) -> dict[str, Any] | None:
    try:
        return get_current_user(request)
    except (UnauthorizedException, HTTPException):
        return None


__all__ = [
    "get_current_user",
    "get_optional_current_user",
    "require_role",
    "require_self_or_admin",
]
