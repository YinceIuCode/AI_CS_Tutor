import pytest
from fastapi.testclient import TestClient

from modules.api.__main__ import app
from modules.authenticate.security import create_access_token
from modules.common.config import settings


@pytest.fixture
def client():
    return TestClient(app)


def test_root_and_health(client):
    root = client.get("/")
    assert root.status_code == 200
    assert root.json()["status"] == "online"

    health = client.get("/health")
    assert health.status_code == 200
    body = health.json()
    assert body["status"] == "healthy"
    assert "databaseConfigured" in body
    assert "judgeConfigured" in body


def test_request_id_is_echoed_and_generated(client):
    supplied = client.get("/health", headers={"X-Request-Id": "req-123"})
    assert supplied.headers["x-request-id"] == "req-123"

    generated = client.get("/health")
    assert generated.headers.get("x-request-id")


def test_validation_errors_use_standard_envelope(client):
    response = client.post("/api/auth/login", json={})
    assert response.status_code == 422
    body = response.json()
    assert body["success"] is False
    assert body["message"] == "Request validation failed"
    assert body["details"]


def test_custom_validator_errors_are_serializable(client, monkeypatch):
    monkeypatch.setattr(
        settings, "api_jwt_key", "test-secret-key-for-api-tests-32bytes"
    )
    token = create_access_token(
        user_id="user-1",
        email="user@example.com",
        role="student",
        account_type="registered",
    )
    response = client.put(
        "/api/progress/user-1",
        headers={"Authorization": f"Bearer {token}"},
        json={"hintsRemaining": {"default": -1}},
    )
    assert response.status_code == 422
    body = response.json()
    assert body["success"] is False
    assert body["details"][0]["type"] == "value_error"
    assert "non-negative" in body["details"][0]["msg"]


def test_cors_preflight_allows_configured_origin(client):
    response = client.options(
        "/api/roadmap",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
    assert response.headers["access-control-allow-credentials"] == "true"


def test_unknown_route_uses_standard_envelope(client):
    response = client.get("/api/does-not-exist")
    assert response.status_code == 404
    body = response.json()
    assert body["success"] is False
    assert "message" in body
