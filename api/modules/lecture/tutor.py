"""Socratic tutor guidance endpoint."""

from __future__ import annotations

import logging

from fastapi import APIRouter

from modules.common.request import TutorGuidanceRequest
from modules.common.response import error_response, success_response
from services.ai.client import AIService
from services.database import DatabaseError, DatabaseService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/lecture", tags=["Lecture"])


@router.post("/tasks/{task_id}/guidance")
def create_task_guidance(task_id: str, payload: TutorGuidanceRequest):
    """Return Socratic guidance for a task without leaking the solution."""
    try:
        task = DatabaseService.get_task_by_id(task_id)
    except DatabaseError:
        logger.exception("Database error during tutor task lookup")
        return error_response(
            message="Database service is currently unavailable. Please try again later.",
            status_code=503,
        )

    if not task:
        return error_response(message="Task not found.", status_code=404)

    node_id = payload.nodeId or task.get("node_id")
    node: dict = {}
    if node_id:
        try:
            node = DatabaseService.get_roadmap_node_by_id(node_id) or {}
        except DatabaseError:
            logger.warning("Could not load roadmap node %s for tutor context", node_id)

    result = AIService.generate_socratic_guidance(
        topic_label=str(node.get("label") or task.get("title") or "Course topic"),
        task_title=str(task.get("title") or "Current task"),
        student_code=payload.studentCode,
        student_question=payload.studentMessage,
        error_log=payload.errorLog,
        socratic_profile=node.get("socratic_profile") or {},
    )
    return success_response(data=result, message="Tutor response generated.")


__all__ = ["router"]
