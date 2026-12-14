"""Shared pytest fixtures for the backend test suite.

Test files are organised by boundary:

- ``tests/module/`` exercises services and domain modules directly.
- ``tests/api/`` exercises the FastAPI application over HTTP.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from modules.api.__main__ import app


@pytest.fixture
def client() -> TestClient:
    """Return a test client bound to the real FastAPI application."""
    return TestClient(app)
