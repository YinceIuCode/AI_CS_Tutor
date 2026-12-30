import json
import sys
from datetime import datetime
from pathlib import Path
from unittest.mock import MagicMock, patch

API_DIR = Path(__file__).resolve().parents[1]
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

from modules.authenticate.signup import CURRENT_POLICY_VERSION, signup
from modules.common.config import settings
from modules.common.request import SignupRequest


def test_signup_rejects_when_policy_not_accepted():
    req = SignupRequest(
        fullName="Alice Nguyen",
        email="alice@example.com",
        password="Password123",
        confirmPassword="Password123",
        policy_accepted=False,
    )
    fake_db = MagicMock()
    with patch("modules.authenticate.signup.DatabaseService", fake_db):
        res = signup(req)

    assert res.status_code == 400
    body = json.loads(res.body.decode("utf-8"))
    assert "Terms of Service and Shared Knowledge Policy" in body["message"]
    fake_db.create_user_with_progress.assert_not_called()


def test_signup_saves_policy_accepted_at_and_version_when_accepted(monkeypatch):
    monkeypatch.setattr(settings, "enable_email_otp", False)
    req = SignupRequest(
        fullName="Bob Tran",
        email="bob@example.com",
        password="Password123",
        confirmPassword="Password123",
        policy_accepted=True,
        policy_version="v1.0",
    )
    captured_user_data: dict = {}

    def fake_create(user_data: dict, **_kwargs):
        captured_user_data.update(user_data)
        return dict(user_data)

    fake_db = MagicMock()
    fake_db.get_user_by_email.return_value = None
    fake_db.create_user_with_progress.side_effect = fake_create

    with patch("modules.authenticate.signup.DatabaseService", fake_db):
        res = signup(req)

    assert res.status_code == 201
    assert captured_user_data["policy_version"] == CURRENT_POLICY_VERSION == "v1.0"
    assert isinstance(captured_user_data["policy_accepted_at"], str)
    parsed_dt = datetime.fromisoformat(captured_user_data["policy_accepted_at"])
    assert parsed_dt.tzinfo is not None
