"""Authentication resources: sessions, the current profile and guest accounts."""

from __future__ import annotations

import logging
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel

from modules.authenticate.deps import get_current_user
from modules.authenticate.security import (
    create_access_token,
    create_refresh_token,
    get_client_ip,
    hash_password,
    login_limiter,
    verify_password_with_timing_mitigation,
    verify_token,
)
from modules.authenticate.service import (
    build_user_payload,
    handle_configuration_error,
    handle_database_error,
    set_auth_cookies,
)
from modules.common.config import settings
from modules.common.error import ConfigurationError
from modules.common.request import LoginRequest, RefreshRequest
from modules.common.response import error_response, success_response
from services.database import DatabaseError, DatabaseService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/authenticate", tags=["Authentication"])


@router.post("/sessions")
def login(request_data: LoginRequest, request: Request):
    """Authenticate a registered user and issue access/refresh tokens."""
    client_ip = get_client_ip(request)
    email = request_data.email.strip().lower()
    password = request_data.password

    is_allowed, remaining_seconds = login_limiter.check(client_ip, email)
    if not is_allowed:
        return error_response(
            message=(
                "Too many failed login attempts. "
                f"Please try again in {remaining_seconds} seconds."
            ),
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            details={"retryAfter": remaining_seconds},
        )

    try:
        user = DatabaseService.get_user_by_email(email)
    except DatabaseError as exc:
        return handle_database_error(exc, "login.get_user_by_email")

    stored_hash = user.get("password_hash") if user else None
    is_valid, needs_upgrade = verify_password_with_timing_mitigation(
        password, stored_hash
    )

    if not user or not is_valid:
        _failures, lock_seconds = login_limiter.record_failure(client_ip, email)
        if lock_seconds > 0:
            return error_response(
                message=(
                    "Too many failed login attempts. "
                    f"Your account is locked for {lock_seconds} seconds."
                ),
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                details={"retryAfter": lock_seconds},
            )
        return error_response(
            message="Email or password is incorrect.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    login_limiter.record_success(client_ip, email)

    is_admin_user = (
        str(user.get("role") or "").strip().lower() == "admin"
        or bool(user.get("is_admin"))
    )
    if (
        settings.enable_email_otp
        and not is_admin_user
        and not DatabaseService.is_user_verified(user)
    ):
        return error_response(
            message="Your email is not verified yet. Please enter the 6-digit verification code sent to your email.",
            status_code=status.HTTP_403_FORBIDDEN,
            details={"requiresVerification": True, "email": email},
        )

    user_id = user["id"]
    if needs_upgrade:
        try:
            DatabaseService.update_user_password(user_id, hash_password(password))
        except (DatabaseError, ValueError) as exc:
            logger.warning(
                "Failed to upgrade password hash for user %s: %s", user_id, exc
            )

    role = user.get("role", "student")
    account_type = user.get("account_type", "registered")
    full_name = user.get("full_name") or email

    try:
        access_token = create_access_token(
            user_id=user_id,
            email=email,
            role=role,
            account_type=account_type,
        )
        refresh_token = create_refresh_token(user_id=user_id)
    except ConfigurationError as exc:
        return handle_configuration_error(exc)

    hint_tokens = 0
    try:
        hint_tokens = DatabaseService.get_user_hint_tokens(str(user_id))
    except Exception:
        hint_tokens = 0

    roadmap_done, workspace_done = DatabaseService.get_user_onboarding_flags(user)
    user_payload = build_user_payload(
        user_id=user_id,
        email=email,
        full_name=full_name,
        role=role,
        account_type=account_type,
        hint_tokens=hint_tokens,
        roadmap_onboarding_completed=roadmap_done,
        workspace_onboarding_completed=workspace_done,
    )

    json_response = success_response(
        data={"accessToken": access_token, "user": user_payload, "hint_tokens": hint_tokens},
        message="Login successful.",
    )
    set_auth_cookies(
        json_response, access_token=access_token, refresh_token=refresh_token
    )
    return json_response


@router.patch("/sessions/current")
def refresh_token_endpoint(request: Request, body: RefreshRequest | None = None):
    """Issue a new access token from a valid refresh token."""
    if not settings.is_jwt_configured:
        return handle_configuration_error(
            ConfigurationError("API_JWT_KEY is not configured")
        )

    token = request.cookies.get("refreshToken") or request.cookies.get("refresh_token")
    if not token and body and body.refreshToken:
        token = body.refreshToken

    if not token:
        return error_response(
            message="Refresh token not found. Please sign in again.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    payload = verify_token(token, expected_type="refresh")
    if not payload:
        return error_response(
            message="Refresh token is invalid or expired.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    user_id = payload.get("sub")
    if not user_id:
        return error_response(
            message="Refresh token does not contain a user id.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    try:
        user = DatabaseService.get_user_by_id(user_id)
    except DatabaseError as exc:
        return handle_database_error(exc, "refresh.get_user_by_id")

    if not user:
        return error_response(
            message="The user no longer exists.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    role = user.get("role", "student")
    account_type = user.get("account_type", "registered")
    email = user.get("email", "")
    full_name = user.get("full_name") or email

    try:
        new_access_token = create_access_token(
            user_id=user_id,
            email=email,
            role=role,
            account_type=account_type,
        )
    except ConfigurationError as exc:
        return handle_configuration_error(exc)

    roadmap_done, workspace_done = DatabaseService.get_user_onboarding_flags(user)
    user_payload = build_user_payload(
        user_id=user_id,
        email=email,
        full_name=full_name,
        role=role,
        account_type=account_type,
        roadmap_onboarding_completed=roadmap_done,
        workspace_onboarding_completed=workspace_done,
    )

    json_response = success_response(
        data={"accessToken": new_access_token, "user": user_payload},
        message="Token refreshed successfully.",
    )
    set_auth_cookies(json_response, access_token=new_access_token)
    return json_response


@router.get("/users/me")
def get_current_user_profile(
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
):
    """Return the profile of the authenticated user."""
    user_id = current_user.get("id")
    if not user_id:
        return error_response(
            message="User id is missing from the session.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    try:
        db_user = DatabaseService.get_user_by_id(user_id)
    except DatabaseError as exc:
        return handle_database_error(exc, "me.get_user_by_id")

    if not db_user:
        return error_response(
            message="User does not exist.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    hint_tokens = 0
    try:
        hint_tokens = DatabaseService.get_user_hint_tokens(str(db_user["id"]))
    except Exception:
        hint_tokens = 0

    roadmap_done, workspace_done = DatabaseService.get_user_onboarding_flags(db_user)
    user_payload = build_user_payload(
        user_id=db_user["id"],
        email=db_user.get("email"),
        full_name=db_user.get("full_name"),
        role=db_user.get("role", "student"),
        account_type=db_user.get("account_type", "registered"),
        hint_tokens=hint_tokens,
        roadmap_onboarding_completed=roadmap_done,
        workspace_onboarding_completed=workspace_done,
    )
    return success_response(
        data={"user": user_payload, "hint_tokens": hint_tokens},
        message="Profile retrieved.",
    )


class OnboardingUpdateRequest(BaseModel):
    roadmapCompleted: bool | None = None
    workspaceCompleted: bool | None = None
    roadmap_onboarding_completed: bool | None = None
    workspace_onboarding_completed: bool | None = None


@router.patch("/users/me/onboarding")
def update_current_user_onboarding(
    payload: OnboardingUpdateRequest,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
):
    """Persist onboarding completion flags for the authenticated user."""
    user_id = current_user.get("id")
    if not user_id:
        return error_response(
            message="User id is missing from the session.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    roadmap_val = (
        payload.roadmapCompleted
        if payload.roadmapCompleted is not None
        else payload.roadmap_onboarding_completed
    )
    workspace_val = (
        payload.workspaceCompleted
        if payload.workspaceCompleted is not None
        else payload.workspace_onboarding_completed
    )

    updated = DatabaseService.update_user_onboarding(
        str(user_id),
        roadmap_completed=roadmap_val,
        workspace_completed=workspace_val,
    )

    db_user: dict[str, Any] = {}
    try:
        db_user = DatabaseService.get_user_by_id(str(user_id)) or {}
    except DatabaseError:
        db_user = {}

    hint_tokens = 0
    try:
        hint_tokens = DatabaseService.get_user_hint_tokens(str(user_id))
    except Exception:
        hint_tokens = 0

    user_payload = build_user_payload(
        user_id=str(user_id),
        email=db_user.get("email") or current_user.get("email"),
        full_name=db_user.get("full_name") or current_user.get("full_name"),
        role=db_user.get("role") or current_user.get("role") or "student",
        account_type=db_user.get("account_type") or current_user.get("account_type") or "registered",
        hint_tokens=hint_tokens,
        roadmap_onboarding_completed=updated["roadmap"],
        workspace_onboarding_completed=updated["workspace"],
    )
    return success_response(
        data={
            "user": user_payload,
            "roadmapOnboardingCompleted": updated["roadmap"],
            "workspaceOnboardingCompleted": updated["workspace"],
            "roadmap_onboarding_completed": updated["roadmap"],
            "workspace_onboarding_completed": updated["workspace"],
        },
        message="Onboarding status updated.",
    )


@router.post("/guests")
def login_as_guest():
    """Create a temporary guest account and progress row."""
    if not settings.allow_guest_login:
        return error_response(
            message="Guest login is disabled. Please register with a verified email.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    guest_id = str(uuid.uuid4())
    guest_email = f"guest_{guest_id[:8]}@offbyone.local"
    guest_user_data = {
        "id": guest_id,
        "email": guest_email,
        "full_name": "Guest Student",
        "password_hash": None,
        "role": "student",
        "account_type": "guest",
    }

    try:
        created_guest = DatabaseService.create_user_with_progress(guest_user_data)
    except DatabaseError as exc:
        return handle_database_error(exc, "guest.create_user_with_progress")

    if not created_guest:
        return error_response(
            message="Could not create a guest session in the database.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    persisted_id = created_guest.get("id") or guest_id
    persisted_email = created_guest.get("email") or guest_email
    persisted_role = created_guest.get("role") or "student"
    persisted_account_type = created_guest.get("account_type") or "guest"
    persisted_full_name = created_guest.get("full_name") or "Guest Student"

    try:
        access_token = create_access_token(
            user_id=persisted_id,
            email=persisted_email,
            role=persisted_role,
            account_type=persisted_account_type,
        )
    except ConfigurationError as exc:
        return handle_configuration_error(exc)

    user_payload = build_user_payload(
        user_id=persisted_id,
        email=persisted_email,
        full_name=persisted_full_name,
        role=persisted_role,
        account_type=persisted_account_type,
        hint_tokens=0,
    )
    json_response = success_response(
        data={"accessToken": access_token, "user": user_payload, "hint_tokens": 0},
        message="Guest session created.",
    )
    set_auth_cookies(json_response, access_token=access_token)
    return json_response


legacy_router = APIRouter(prefix="/api/auth", tags=["Authentication"])
legacy_router.add_api_route("/login", login, methods=["POST"])
legacy_router.add_api_route("/refresh", refresh_token_endpoint, methods=["POST"])
legacy_router.add_api_route("/me", get_current_user_profile, methods=["GET"])
legacy_router.add_api_route("/me/onboarding", update_current_user_onboarding, methods=["PATCH"])
legacy_router.add_api_route("/guest", login_as_guest, methods=["POST"])
