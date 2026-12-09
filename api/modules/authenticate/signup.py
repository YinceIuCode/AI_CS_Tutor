from __future__ import annotations

from datetime import datetime, timezone
import logging
import re
import uuid

from fastapi import APIRouter, status

from modules.authenticate.security import (
    create_access_token,
    create_refresh_token,
    hash_password,
)
from modules.authenticate.service import (
    build_user_payload,
    handle_configuration_error,
    handle_database_error,
    set_auth_cookies,
)
from modules.common.error import ConfigurationError
from modules.common.request import SignupRequest
from modules.common.response import error_response, success_response
from services.database import (
    DatabaseError,
    DatabaseService,
    DuplicateRecordError,
)
from services.database.users import STARTER_HINT_TOKENS

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/authenticate", tags=["Authentication"])

EMAIL_REGEX = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
CURRENT_POLICY_VERSION = "v1.0"


def _validate_signup(request: SignupRequest) -> tuple[str, str, str] | None:
    full_name = request.fullName.strip()
    if not full_name:
        return None

    email = request.email.strip().lower()
    if not email or not EMAIL_REGEX.match(email):
        return None

    password = request.password
    if len(password) < 8 or len(password.encode("utf-8")) > 72:
        return None

    if request.confirmPassword is not None and request.confirmPassword != password:
        return None

    return full_name, email, password


@router.post("/users")
def signup(request: SignupRequest):
    validated = _validate_signup(request)
    if validated is None:
        return error_response(
            message=(
                "Invalid registration data. Provide a full name, a valid email, "
                "and a password of 8-72 bytes."
            ),
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    if request.policy_accepted is not True:
        return error_response(
            message="You must accept the Terms of Service and Shared Knowledge Policy to register.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    full_name, email, password = validated

    try:
        existing_user = DatabaseService.get_user_by_email(email)
    except DatabaseError as exc:
        return handle_database_error(exc, "signup.get_user_by_email")

    if existing_user:
        return error_response(
            message="This email is already registered. Please sign in instead.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    new_user_id = str(uuid.uuid4())
    try:
        password_hash = hash_password(password)
    except ValueError as exc:
        return error_response(
            message=str(exc),
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    policy_version = (request.policy_version or CURRENT_POLICY_VERSION).strip() or CURRENT_POLICY_VERSION
    policy_accepted_at = datetime.now(timezone.utc).isoformat()

    new_user_data = {
        "id": new_user_id,
        "email": email,
        "full_name": full_name,
        "password_hash": password_hash,
        "role": "student",
        "account_type": "registered",
        "policy_accepted_at": policy_accepted_at,
        "policy_version": policy_version,
    }

    try:
        created_user = DatabaseService.create_user_with_progress(new_user_data)
    except DuplicateRecordError:
        return error_response(
            message="This email is already registered. Please sign in instead.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    except DatabaseError as exc:
        return handle_database_error(exc, "signup.create_user_with_progress")

    if not created_user:
        return error_response(
            message="Could not create the account. Please try again later.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    user_id = created_user.get("id") or new_user_id

    try:
        access_token = create_access_token(
            user_id=user_id,
            email=email,
            role="student",
            account_type="registered",
        )
        refresh_token = create_refresh_token(user_id=user_id)
    except ConfigurationError as exc:
        return handle_configuration_error(exc)

    user_payload = build_user_payload(
        user_id=user_id,
        email=email,
        full_name=full_name,
        role="student",
        account_type="registered",
        hint_tokens=STARTER_HINT_TOKENS,
    )
    json_response = success_response(
        data={
            "accessToken": access_token,
            "user": user_payload,
            "hint_tokens": STARTER_HINT_TOKENS,
            "hintTokens": STARTER_HINT_TOKENS,
        },
        message="Registration successful.",
        status_code=status.HTTP_201_CREATED,
    )
    set_auth_cookies(
        json_response, access_token=access_token, refresh_token=refresh_token
    )
    return json_response


legacy_router = APIRouter(prefix="/api/auth", tags=["Authentication"])
legacy_router.add_api_route("/register", signup, methods=["POST"])
legacy_router.add_api_route("/signup", signup, methods=["POST"])
