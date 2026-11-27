from typing import Any, Dict, List, Optional
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict


class PublicUserDTO(BaseModel):
    """Strict public user DTO (excludes password_hash and internal tokens)."""
    model_config = ConfigDict(extra="ignore")

    id: str
    email: str
    fullName: str
    role: str = "student"
    accountType: str = "registered"


class UserProgressDTO(BaseModel):
    """Strict user progress DTO matching Supabase jsonb schema."""
    model_config = ConfigDict(extra="ignore")

    userId: str
    completedTasks: Dict[str, Any] = {}
    quizAnswers: Dict[str, Any] = {}
    codeDrafts: Dict[str, Any] = {}
    hintsRemaining: Dict[str, int] = {}
    roadmapFlowState: Optional[str] = None
    updatedAt: Optional[str] = None


class TaskDetailDTO(BaseModel):
    """Strict task detail DTO preventing raw JSONB over-exposure."""
    model_config = ConfigDict(extra="ignore")

    id: str
    nodeId: Optional[str] = None
    title: str
    type: str
    description: Optional[str] = None
    markdownContent: Optional[str] = None
    content: Optional[str] = None
    slideReference: Optional[str] = None
    keyTakeaways: Optional[List[str]] = None
    estimatedMinutes: Optional[int] = None
    question: Optional[str] = None
    questions: Optional[List[Dict[str, Any]]] = None
    options: Optional[List[Dict[str, Any]]] = None
    problemStatement: Optional[str] = None
    constraints: Optional[List[str]] = None
    starterCode: Optional[str] = None
    language: Optional[str] = None
    testCases: Optional[List[Dict[str, Any]]] = None
    hints: Optional[List[str]] = None


def success_response(data: Any = None, message: str = "Success", status_code: int = 200) -> JSONResponse:
    content = {
        "success": True,
        "message": message,
    }
    if data is not None:
        if isinstance(data, BaseModel):
            content.update(data.model_dump(exclude_none=True))
        elif isinstance(data, dict):
            content.update(data)
        else:
            content["data"] = data
    return JSONResponse(status_code=status_code, content=content)


def error_response(message: str = "Error occurred", status_code: int = 400, details: Optional[Any] = None) -> JSONResponse:
    content = {
        "success": False,
        "message": message,
    }
    if details:
        content["details"] = details
    return JSONResponse(status_code=status_code, content=content)
