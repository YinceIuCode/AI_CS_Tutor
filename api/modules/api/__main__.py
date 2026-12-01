"""FastAPI application entry point.

Run with ``uvicorn modules.api.__main__:app`` or ``python -m modules.api``.
"""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from modules.authenticate.login import router as login_router
from modules.authenticate.logout import router as logout_router
from modules.authenticate.signup import router as signup_router
from modules.common.config import settings
from modules.common.observability import (
    RequestContextMiddleware,
    configure_logging,
    register_exception_handlers,
)
from modules.exercise.evaluate import router as judge_router
from modules.lecture.ocr import router as ocr_router
from modules.lecture.roadmap import router as roadmap_router
from modules.lecture.tutor import router as tutor_router

configure_logging()

app = FastAPI(
    title="OffByOne AI CS Tutor API",
    description=(
        "Backend API service and security gateway connecting the Next.js client "
        "to Supabase, the code judge and the Socratic tutor."
    ),
    version="2.0.0",
)

app.add_middleware(RequestContextMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Request-Id"],
    expose_headers=["X-Request-Id"],
)

register_exception_handlers(app)

# Feature routers.
app.include_router(login_router)
app.include_router(signup_router)
app.include_router(logout_router)
app.include_router(roadmap_router)
app.include_router(ocr_router)
app.include_router(judge_router)
app.include_router(tutor_router)


@app.get("/", tags=["Health"])
def read_root() -> dict[str, object]:
    """Return service metadata."""
    return {
        "status": "online",
        "service": "OffByOne AI CS Tutor Backend",
        "version": "2.0.0",
        "docs_url": "/docs",
    }


@app.get("/health", tags=["Health"])
def health_check() -> dict[str, object]:
    """Liveness probe used by the container orchestrator."""
    return {
        "status": "healthy",
        "databaseConfigured": settings.is_database_configured,
        "judgeConfigured": settings.api_judge_backend,
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8000)
