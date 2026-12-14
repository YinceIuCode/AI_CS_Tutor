from __future__ import annotations

from datetime import datetime, timezone
import logging
import re
import uuid

from fastapi import APIRouter, BackgroundTasks, status

from modules.authenticate.otp_store import (
    clear_otp,
    get_resend_cooldown_remaining,
    issue_otp,
    verify_otp,
)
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
from modules.common.config import settings
from modules.common.error import ConfigurationError
from modules.common.request import (
    ForgotPasswordRequest,
    ResendOtpRequest,
    ResetPasswordRequest,
    SignupRequest,
    VerifyOtpRequest,
)
from modules.common.response import error_response, success_response
from services.database import (
    DatabaseError,
    DatabaseService,
    DuplicateRecordError,
)
from services.database.users import STARTER_HINT_TOKENS
from services.email import EmailDeliveryError, send_otp_email, send_welcome_email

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


def _issue_session_response(
    *,
    user_id: str,
    email: str,
    full_name: str,
    role: str = "student",
    account_type: str = "registered",
    hint_tokens: int = STARTER_HINT_TOKENS,
    message: str = "Registration successful.",
    status_code: int = status.HTTP_201_CREATED,
):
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

    user_payload = build_user_payload(
        user_id=user_id,
        email=email,
        full_name=full_name,
        role=role,
        account_type=account_type,
        hint_tokens=hint_tokens,
    )
    json_response = success_response(
        data={
            "accessToken": access_token,
            "user": user_payload,
            "hint_tokens": hint_tokens,
            "hintTokens": hint_tokens,
        },
        message=message,
        status_code=status_code,
    )
    set_auth_cookies(
        json_response, access_token=access_token, refresh_token=refresh_token
    )
    return json_response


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

    try:
        password_hash = hash_password(password)
    except ValueError as exc:
        return error_response(
            message=str(exc),
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    if existing_user:
        if settings.enable_email_otp and not DatabaseService.is_user_verified(existing_user):
            existing_id = str(existing_user.get("id") or "")
            try:
                DatabaseService.update_user_password(existing_id, password_hash)
                DatabaseService.update_user_full_name(existing_id, full_name)
            except DatabaseError as exc:
                return handle_database_error(exc, "signup.refresh_unverified_user")

            cooldown_remaining = get_resend_cooldown_remaining("signup", email)
            if cooldown_remaining > 0:
                return success_response(
                    data={
                        "requiresVerification": True,
                        "email": email,
                        "expiresInSeconds": settings.otp_ttl_seconds,
                        "resendCooldownSeconds": cooldown_remaining,
                    },
                    message="A verification code was already sent to your email. Please enter the 6-digit OTP.",
                    status_code=status.HTTP_200_OK,
                )

            otp_code, ttl_seconds = issue_otp("signup", email)
            try:
                send_otp_email(
                    to_email=email,
                    otp_code=otp_code,
                    purpose="signup",
                    ttl_seconds=ttl_seconds,
                    full_name=full_name,
                )
            except EmailDeliveryError as exc:
                clear_otp("signup", email)
                return error_response(
                    message=exc.message,
                    status_code=exc.status_code,
                )

            return success_response(
                data={
                    "requiresVerification": True,
                    "email": email,
                    "expiresInSeconds": ttl_seconds,
                    "resendCooldownSeconds": settings.otp_resend_cooldown_seconds,
                },
                message="Verification code sent to your email. Please enter the 6-digit OTP to activate your account.",
                status_code=status.HTTP_201_CREATED,
            )

        return error_response(
            message="This email is already registered. Please sign in instead.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    new_user_id = str(uuid.uuid4())
    policy_version = (
        request.policy_version or CURRENT_POLICY_VERSION
    ).strip() or CURRENT_POLICY_VERSION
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

    require_otp = bool(settings.enable_email_otp)

    try:
        created_user = DatabaseService.create_user_with_progress(
            new_user_data,
            unverified=require_otp,
        )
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

    user_id = str(created_user.get("id") or new_user_id)

    if require_otp:
        otp_code, ttl_seconds = issue_otp("signup", email)
        try:
            send_otp_email(
                to_email=email,
                otp_code=otp_code,
                purpose="signup",
                ttl_seconds=ttl_seconds,
                full_name=full_name,
            )
        except EmailDeliveryError as exc:
            clear_otp("signup", email)
            try:
                DatabaseService.delete_user(user_id)
            except Exception:
                logger.warning("Could not rollback unverified user %s after email delivery failure", user_id)
            return error_response(
                message=exc.message,
                status_code=exc.status_code,
            )

        return success_response(
            data={
                "requiresVerification": True,
                "email": email,
                "expiresInSeconds": ttl_seconds,
                "resendCooldownSeconds": settings.otp_resend_cooldown_seconds,
            },
            message="Verification code sent to your email. Please enter the 6-digit OTP to activate your account.",
            status_code=status.HTTP_201_CREATED,
        )

    return _issue_session_response(
        user_id=user_id,
        email=email,
        full_name=full_name,
        role="student",
        account_type="registered",
        hint_tokens=STARTER_HINT_TOKENS,
        message="Registration successful.",
        status_code=status.HTTP_201_CREATED,
    )


def _send_welcome_email_safe(to_email: str, full_name: str | None) -> None:
    try:
        send_welcome_email(to_email=to_email, full_name=full_name)
    except Exception as exc:
        logger.warning("Failed to send welcome email to %s: %s", to_email, exc)


@router.post("/verify-otp")
def verify_signup_otp(request: VerifyOtpRequest, background_tasks: BackgroundTasks):
    email = request.email.strip().lower()
    if not email or not EMAIL_REGEX.match(email):
        return error_response(
            message="Please enter a valid email address.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    try:
        user = DatabaseService.get_user_by_email(email)
    except DatabaseError as exc:
        return handle_database_error(exc, "verify_otp.get_user_by_email")

    if not user:
        return error_response(
            message="No pending account found for this email address.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    if DatabaseService.is_user_verified(user):
        return error_response(
            message="This account is already verified. Please sign in.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    ok, msg = verify_otp("signup", email, request.otp)
    if not ok:
        return error_response(
            message=msg,
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    user_id = str(user["id"])
    DatabaseService.mark_user_verified(user_id)

    full_name = str(user.get("full_name") or email)
    background_tasks.add_task(_send_welcome_email_safe, email, full_name)

    hint_tokens = STARTER_HINT_TOKENS
    try:
        hint_tokens = DatabaseService.get_user_hint_tokens(user_id)
    except Exception:
        hint_tokens = STARTER_HINT_TOKENS

    return _issue_session_response(
        user_id=user_id,
        email=email,
        full_name=full_name,
        role=str(user.get("role") or "student"),
        account_type=str(user.get("account_type") or "registered"),
        hint_tokens=hint_tokens,
        message="Email verified successfully! Your account is now active.",
        status_code=status.HTTP_200_OK,
    )


@router.post("/resend-otp")
def resend_otp(request: ResendOtpRequest):
    email = request.email.strip().lower()
    purpose = (request.purpose or "signup").strip().lower()
    if purpose not in ("signup", "reset"):
        purpose = "signup"

    if not email or not EMAIL_REGEX.match(email):
        return error_response(
            message="Please enter a valid email address.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    cooldown_remaining = get_resend_cooldown_remaining(purpose, email)
    if cooldown_remaining > 0:
        return error_response(
            message=f"Please wait {cooldown_remaining} seconds before requesting a new code.",
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            details={"retryAfter": cooldown_remaining},
        )

    try:
        user = DatabaseService.get_user_by_email(email)
    except DatabaseError as exc:
        return handle_database_error(exc, "resend_otp.get_user_by_email")

    if not user or str(user.get("account_type") or "") == "guest":
        return error_response(
            message="No registered account found with this email address.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    if purpose == "signup" and DatabaseService.is_user_verified(user):
        return error_response(
            message="This account is already verified. Please sign in.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    otp_code, ttl_seconds = issue_otp(purpose, email)
    try:
        send_otp_email(
            to_email=email,
            otp_code=otp_code,
            purpose=purpose,
            ttl_seconds=ttl_seconds,
            full_name=user.get("full_name"),
        )
    except EmailDeliveryError as exc:
        clear_otp(purpose, email)
        return error_response(
            message=exc.message,
            status_code=exc.status_code,
        )

    return success_response(
        data={
            "email": email,
            "expiresInSeconds": ttl_seconds,
            "resendCooldownSeconds": settings.otp_resend_cooldown_seconds,
        },
        message="A new 6-digit verification code has been sent to your email.",
        status_code=status.HTTP_200_OK,
    )


@router.post("/forgot-password")
def forgot_password(request: ForgotPasswordRequest):
    email = request.email.strip().lower()
    if not email or not EMAIL_REGEX.match(email):
        return error_response(
            message="Please enter a valid email address.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    cooldown_remaining = get_resend_cooldown_remaining("reset", email)
    if cooldown_remaining > 0:
        return error_response(
            message=f"Please wait {cooldown_remaining} seconds before requesting another reset code.",
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            details={"retryAfter": cooldown_remaining},
        )

    try:
        user = DatabaseService.get_user_by_email(email)
    except DatabaseError as exc:
        return handle_database_error(exc, "forgot_password.get_user_by_email")

    if not user or str(user.get("account_type") or "") == "guest":
        return error_response(
            message="No registered account found with this email address.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    otp_code, ttl_seconds = issue_otp("reset", email)
    try:
        send_otp_email(
            to_email=email,
            otp_code=otp_code,
            purpose="reset",
            ttl_seconds=ttl_seconds,
            full_name=user.get("full_name"),
        )
    except EmailDeliveryError as exc:
        clear_otp("reset", email)
        return error_response(
            message=exc.message,
            status_code=exc.status_code,
        )

    return success_response(
        data={
            "email": email,
            "expiresInSeconds": ttl_seconds,
            "resendCooldownSeconds": settings.otp_resend_cooldown_seconds,
        },
        message="A 6-digit password reset code has been sent to your email.",
        status_code=status.HTTP_200_OK,
    )


@router.post("/reset-password")
def reset_password(request: ResetPasswordRequest):
    email = request.email.strip().lower()
    if not email or not EMAIL_REGEX.match(email):
        return error_response(
            message="Please enter a valid email address.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    new_password = request.newPassword
    if len(new_password) < 8 or len(new_password.encode("utf-8")) > 72:
        return error_response(
            message="Password must be between 8 and 72 bytes long.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    if request.confirmPassword is not None and request.confirmPassword != new_password:
        return error_response(
            message="New password and confirm password do not match.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    try:
        user = DatabaseService.get_user_by_email(email)
    except DatabaseError as exc:
        return handle_database_error(exc, "reset_password.get_user_by_email")

    if not user or str(user.get("account_type") or "") == "guest":
        return error_response(
            message="No registered account found with this email address.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    ok, msg = verify_otp("reset", email, request.otp)
    if not ok:
        return error_response(
            message=msg,
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    try:
        new_hash = hash_password(new_password)
    except ValueError as exc:
        return error_response(
            message=str(exc),
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    user_id = str(user["id"])
    try:
        updated = DatabaseService.update_user_password(user_id, new_hash)
    except DatabaseError as exc:
        return handle_database_error(exc, "reset_password.update_user_password")

    if not updated:
        return error_response(
            message="Could not update password. Please try again.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    if not DatabaseService.is_user_verified(user):
        DatabaseService.mark_user_verified(user_id)

    return success_response(
        data={"email": email},
        message="Password reset successfully! You can now log in with your new password.",
        status_code=status.HTTP_200_OK,
    )


legacy_router = APIRouter(prefix="/api/auth", tags=["Authentication"])
legacy_router.add_api_route("/register", signup, methods=["POST"])
legacy_router.add_api_route("/signup", signup, methods=["POST"])
legacy_router.add_api_route("/verify-otp", verify_signup_otp, methods=["POST"])
legacy_router.add_api_route("/resend-otp", resend_otp, methods=["POST"])
legacy_router.add_api_route("/forgot-password", forgot_password, methods=["POST"])
legacy_router.add_api_route("/reset-password", reset_password, methods=["POST"])
