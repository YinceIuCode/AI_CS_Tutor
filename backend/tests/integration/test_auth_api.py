from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from modules.authenticate.security import hash_password, login_limiter
from modules.common.config import settings
from services.database import (
    DatabaseService,
    DatabaseUnavailableError,
    DuplicateRecordError,
)


@pytest.fixture(autouse=True)
def _reset_auth_state(monkeypatch):
    DatabaseService.reset_default_instance()
    login_limiter._records.clear()
    monkeypatch.setattr(settings, "api_jwt_key", "test-secret-key-for-auth-tests-32b")
    monkeypatch.setattr(settings, "api_jwt_algorithm", "HS256")
    monkeypatch.setattr(settings, "enable_email_otp", False)
    monkeypatch.setattr(settings, "allow_guest_login", True)
    yield
    DatabaseService.reset_default_instance()
    login_limiter._records.clear()


def test_signup_creates_user_and_progress_atomically(client, monkeypatch):
    captured: dict = {}

    def _fake_create_user_with_progress(user_data, initial_progress=None, **_kwargs):
        captured["user_data"] = dict(user_data)
        captured["initial_progress"] = initial_progress
        return dict(user_data)

    monkeypatch.setattr(
        DatabaseService, "get_user_by_email", staticmethod(lambda email: None)
    )
    monkeypatch.setattr(
        DatabaseService,
        "create_user_with_progress",
        staticmethod(_fake_create_user_with_progress),
    )

    resp = client.post(
        "/authenticate/users",
        json={
            "fullName": "Nguyen Van A",
            "email": "Student@HCMUS.edu.vn",
            "password": "Password123",
            "confirmPassword": "Password123",
            "policy_accepted": True,
        },
    )

    assert resp.status_code == 201
    body = resp.json()
    assert body["success"] is True
    assert body["user"]["email"] == "student@hcmus.edu.vn"
    assert body["user"]["accountType"] == "registered"
    assert body["accessToken"]
    assert resp.cookies.get("accessToken")
    assert resp.cookies.get("refreshToken")
    assert captured["user_data"]["email"] == "student@hcmus.edu.vn"
    assert captured["user_data"]["account_type"] == "registered"


def test_signup_handles_duplicate_race_and_db_unavailable(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService, "get_user_by_email", staticmethod(lambda email: None)
    )
    monkeypatch.setattr(
        DatabaseService,
        "create_user_with_progress",
        staticmethod(
            lambda *args, **kwargs: (_ for _ in ()).throw(DuplicateRecordError("23505"))
        ),
    )

    dup_resp = client.post(
        "/authenticate/users",
        json={
            "fullName": "Dup User",
            "email": "dup@example.com",
            "password": "Password123",
            "policy_accepted": True,
        },
    )
    assert dup_resp.status_code == 400
    assert dup_resp.json()["success"] is False

    monkeypatch.setattr(
        DatabaseService,
        "get_user_by_email",
        staticmethod(
            lambda email: (_ for _ in ()).throw(DatabaseUnavailableError("down"))
        ),
    )
    down_resp = client.post(
        "/authenticate/users",
        json={
            "fullName": "User",
            "email": "user@example.com",
            "password": "Password123",
            "policy_accepted": True,
        },
    )
    assert down_resp.status_code == 503
    assert down_resp.json()["success"] is False


def test_guest_login_persists_user_and_works_with_me_endpoint(client, monkeypatch):
    users_store: dict[str, dict] = {}
    progress_store: dict[str, dict] = {}

    mock_client = MagicMock()

    def _table(name: str):
        query = MagicMock()
        op_state: dict = {"table": name}

        def _insert(payload):
            op_state["op"] = "insert"
            op_state["payload"] = dict(payload)
            return query

        def _upsert(payload, on_conflict=None):
            op_state["op"] = "upsert"
            op_state["payload"] = dict(payload)
            return query

        def _select(cols="*"):
            op_state["op"] = "select"
            return query

        def _eq(col, val):
            op_state["eq"] = (col, val)
            return query

        def _limit(n):
            return query

        def _execute():
            if op_state["table"] == "users" and op_state.get("op") == "insert":
                row = op_state["payload"]
                users_store[row["id"]] = row
                return SimpleNamespace(data=[row])
            if op_state["table"] == "user_progress" and op_state.get("op") == "upsert":
                row = op_state["payload"]
                progress_store[row["user_id"]] = row
                return SimpleNamespace(data=[row])
            if op_state["table"] == "users" and op_state.get("op") == "select":
                _, uid = op_state["eq"]
                row = users_store.get(uid)
                return SimpleNamespace(data=[row] if row else [])
            return SimpleNamespace(data=[])

        query.insert.side_effect = _insert
        query.upsert.side_effect = _upsert
        query.select.side_effect = _select
        query.eq.side_effect = _eq
        query.limit.side_effect = _limit
        query.execute.side_effect = _execute
        return query

    mock_client.table.side_effect = _table
    monkeypatch.setattr(
        "services.database.client._create_supabase_client", lambda: mock_client
    )

    guest_resp = client.post("/authenticate/guests")
    assert guest_resp.status_code == 200
    guest_body = guest_resp.json()
    guest_id = guest_body["user"]["id"]
    token = guest_body["accessToken"]

    assert guest_id in users_store
    assert users_store[guest_id]["account_type"] == "guest"
    assert users_store[guest_id]["password_hash"] is None
    assert guest_id in progress_store

    me_resp = client.get(
        "/authenticate/users/me", headers={"Authorization": f"Bearer {token}"}
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["user"]["id"] == guest_id
    assert me_resp.json()["user"]["accountType"] == "guest"


def test_login_and_refresh_handle_success_and_db_unavailable(client, monkeypatch):
    pw_hash = hash_password("Secret123")
    stored_user = {
        "id": "u-login-1",
        "email": "alice@example.com",
        "full_name": "Alice",
        "password_hash": pw_hash,
        "role": "student",
        "account_type": "registered",
    }

    monkeypatch.setattr(
        DatabaseService, "get_user_by_email", staticmethod(lambda email: stored_user)
    )
    monkeypatch.setattr(
        DatabaseService, "get_user_by_id", staticmethod(lambda uid: stored_user)
    )

    login_resp = client.post(
        "/authenticate/sessions",
        json={"email": "Alice@Example.com", "password": "Secret123"},
    )
    assert login_resp.status_code == 200
    assert login_resp.json()["user"]["id"] == "u-login-1"
    refresh_cookie = login_resp.cookies.get("refreshToken")
    assert refresh_cookie

    refresh_resp = client.patch(
        "/authenticate/sessions/current", json={"refreshToken": refresh_cookie}
    )
    assert refresh_resp.status_code == 200
    assert refresh_resp.json()["accessToken"]

    monkeypatch.setattr(
        DatabaseService,
        "get_user_by_email",
        staticmethod(
            lambda email: (_ for _ in ()).throw(DatabaseUnavailableError("down"))
        ),
    )
    unavailable_resp = client.post(
        "/authenticate/sessions",
        json={"email": "alice@example.com", "password": "Secret123"},
    )
    assert unavailable_resp.status_code == 503


def test_logout_clears_all_auth_cookies(client):
    response = client.delete("/authenticate/sessions/current")
    assert response.status_code == 200
    assert response.json()["success"] is True

    set_cookies = response.headers.get_list("set-cookie")
    joined = " ".join(set_cookies)
    for name in ("accessToken", "refreshToken"):
        assert name in joined
    assert "Max-Age=0" in joined or "max-age=0" in joined
