"""Shared pytest fixtures for the backend test suite.

Test files are organised by boundary:

- ``tests/unit/`` exercises services and domain helpers in isolation.
- ``tests/integration/`` exercises the FastAPI application over HTTP/SSE.
- ``tests/security/`` exercises RBAC, policy consent, PDF Gatekeeper, Socratic
  guardrails, and execution sandbox isolation.
- ``tests/manual/`` holds live external API / Docker integration tests
  (excluded by ``pytest.ini``).
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from modules.api.__main__ import app
from modules.common.config import settings
from services.database import DatabaseService


@pytest.fixture(autouse=True)
def _isolate_from_live_supabase(monkeypatch):
    """Prevent accidental outbound Supabase calls during offline test runs."""
    monkeypatch.setattr(settings, "supabase_url", "")
    monkeypatch.setattr(settings, "supabase_key", "")
    monkeypatch.setattr(settings, "supabase_service_role_key", "")
    DatabaseService.reset_default_instance()
    yield
    DatabaseService.reset_default_instance()


@pytest.fixture
def client() -> TestClient:
    """Return a test client bound to the real FastAPI application."""
    return TestClient(app)
