from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends

from modules.authenticate.deps import get_current_user
from modules.common.response import success_response
from services.gamification import get_user_gamification_summary

router = APIRouter(prefix="/api", tags=["Gamification"])


@router.get("/achievements")
def get_achievements(
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
):
    summary = get_user_gamification_summary(str(current_user["id"]))
    return success_response(data=summary, message="Achievements retrieved.")


__all__ = ["router"]
