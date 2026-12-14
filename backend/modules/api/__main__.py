from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from modules.admin import router as admin_router
from modules.authenticate.admin_sync import sync_admin_account
from modules.authenticate.login import (
    legacy_router as login_legacy_router,
    router as login_router,
)
from modules.authenticate.logout import (
    legacy_router as logout_legacy_router,
    router as logout_router,
)
from modules.authenticate.signup import (
    legacy_router as signup_legacy_router,
    router as signup_router,
)
from modules.common.config import settings
from modules.common.telemetry import (
    RequestContextMiddleware,
    configure_logging,
    register_exception_handlers,
)
from modules.exercise.evaluate import router as exercise_router
from modules.gamification import router as gamification_router
from modules.judge.evaluate import router as judge_router
from modules.lecture.groups import router as groups_router
from modules.lecture.ocr import router as ocr_router
from modules.lecture.roadmap import (
    legacy_router as roadmap_legacy_router,
    router as roadmap_router,
)
from modules.lecture.tutor import router as lecture_tutor_router
from modules.tutor import router as tutor_router
from modules.visualizer import router as visualizer_router

from services.database import DatabaseService

configure_logging()


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    try:
        DatabaseService.ensure_hint_tokens_schema()
    except Exception:
        pass
    try:
        sync_admin_account()
    except Exception:
        pass
    yield


app = FastAPI(
    title="OffByOne AI CS Tutor API",
    description=(
        "Backend API service and security gateway connecting the Next.js client "
        "to Supabase, the code judge and the Socratic tutor."
    ),
    version="2.0.0",
    lifespan=_lifespan,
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

app.include_router(login_router)
app.include_router(login_legacy_router)
app.include_router(signup_router)
app.include_router(signup_legacy_router)
app.include_router(logout_router)
app.include_router(logout_legacy_router)
app.include_router(roadmap_router)
app.include_router(roadmap_legacy_router)
app.include_router(lecture_tutor_router)
app.include_router(groups_router)
app.include_router(ocr_router)
app.include_router(exercise_router)
app.include_router(judge_router)
app.include_router(tutor_router)
app.include_router(admin_router)
app.include_router(gamification_router)
app.include_router(visualizer_router)


@app.get("/", tags=["Health"])
def read_root() -> dict[str, object]:
    return {
        "status": "online",
        "service": "OffByOne AI CS Tutor Backend",
        "version": "2.0.0",
        "docs_url": "/docs",
    }


@app.get("/health", tags=["Health"])
def health_check() -> dict[str, object]:
    return {
        "status": "healthy",
        "databaseConfigured": settings.is_database_configured,
        "judgeConfigured": settings.api_judge_backend,
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8000)
