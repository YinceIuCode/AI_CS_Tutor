import logging
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status

from modules.authenticate.dependencies import get_current_user
from modules.authenticate.security import (
    ACCESS_TOKEN_EXPIRE_SECONDS,
    REFRESH_TOKEN_EXPIRE_SECONDS,
    create_access_token,
    create_refresh_token,
    get_client_ip,
    hash_password,
    login_limiter,
    verify_password_with_timing_mitigation,
    verify_token,
)
from modules.common.request import LoginRequest, RefreshRequest
from modules.common.response import error_response, success_response
from services.database import (
    DatabaseError,
    DatabaseService,
    DatabaseUnavailableError,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _handle_database_error(exc: DatabaseError, action: str) -> Response:
    """Translate DAL exceptions into consistent HTTP error responses."""
    if isinstance(exc, DatabaseUnavailableError):
        return error_response(
            message="Dịch vụ cơ sở dữ liệu hiện không khả dụng. Vui lòng thử lại sau.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    logger.exception("Database error during %s", action)
    return error_response(
        message="Lỗi hệ thống cơ sở dữ liệu. Vui lòng thử lại sau.",
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


def _set_auth_cookies(
    response: Response,
    access_token: str,
    refresh_token: str | None = None,
) -> None:
    """Attach HttpOnly accessToken (and optional refreshToken) cookies."""
    if refresh_token is not None:
        response.set_cookie(
            key="refreshToken",
            value=refresh_token,
            max_age=REFRESH_TOKEN_EXPIRE_SECONDS,
            httponly=True,
            samesite="lax",
            secure=False,
        )
    response.set_cookie(
        key="accessToken",
        value=access_token,
        max_age=ACCESS_TOKEN_EXPIRE_SECONDS,
        httponly=True,
        samesite="lax",
        secure=False,
    )


def _build_user_payload(
    user_id: str,
    email: str | None,
    full_name: str | None,
    role: str,
    account_type: str,
) -> dict[str, str | None]:
    """Build camelCase user payload expected by the frontend."""
    return {
        "id": user_id,
        "email": email,
        "fullName": full_name,
        "role": role,
        "accountType": account_type,
    }


@router.post("/login")
def login(request_data: LoginRequest, request: Request):
    """
    Xử lý đăng nhập an toàn bằng email và mật khẩu:
    1. Kiểm tra Rate Limiting chống Brute-Force theo cặp (IP, Email).
    2. Tra cứu tài khoản trong database Supabase.
    3. Xác thực mật khẩu kèm phòng chống Timing Attack.
    4. Tự động nâng cấp hash mật khẩu cũ lên chuẩn Bcrypt nếu cần.
    5. Cấp cặp Token kép (Access Token 15 phút, Refresh Token 7 ngày) và set HttpOnly Cookie.
    6. Trả về thông tin user và accessToken cho Frontend.
    """
    client_ip = get_client_ip(request)
    email = request_data.email.strip().lower()
    password = request_data.password

    # 1. Kiểm tra Rate Limiting
    is_allowed, remaining_seconds = login_limiter.check(client_ip, email)
    if not is_allowed:
        return error_response(
            message=f"Tài khoản tạm thời bị khóa do nhập sai nhiều lần. Vui lòng thử lại sau {remaining_seconds} giây.",
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            details={"retryAfter": remaining_seconds},
        )

    # 2. Tìm tài khoản trong database
    try:
        user = DatabaseService.get_user_by_email(email)
    except DatabaseError as exc:
        return _handle_database_error(exc, "login.get_user_by_email")

    stored_hash = user.get("password_hash") if user else None

    # 3. Xác thực mật khẩu với Timing Attack Mitigation
    is_valid, needs_upgrade = verify_password_with_timing_mitigation(password, stored_hash)

    if not user or not is_valid:
        _failures, lock_seconds = login_limiter.record_failure(client_ip, email)
        if lock_seconds > 0:
            return error_response(
                message=f"Đăng nhập thất bại quá nhiều lần. Bạn bị tạm khóa trong {lock_seconds} giây.",
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                details={"retryAfter": lock_seconds},
            )
        return error_response(
            message="Email hoặc mật khẩu không chính xác.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    # Đăng nhập thành công -> Xóa bộ đếm vi phạm
    login_limiter.record_success(client_ip, email)

    # 4. Tự động nâng cấp hash cũ lên Bcrypt nếu cần
    user_id = user["id"]
    if needs_upgrade:
        try:
            new_hash = hash_password(password)
            DatabaseService.update_user_password(user_id, new_hash)
        except DatabaseError as exc:
            logger.warning("Failed to auto-upgrade password hash for user %s: %s", user_id, exc)

    # 5. Cấp cặp JWT Tokens
    role = user.get("role", "student")
    account_type = user.get("account_type", "registered")
    full_name = user.get("full_name") or user.get("email")

    access_token = create_access_token(
        user_id=user_id,
        email=email,
        role=role,
        account_type=account_type,
    )
    refresh_token = create_refresh_token(user_id=user_id)

    user_payload = _build_user_payload(
        user_id=user_id,
        email=email,
        full_name=full_name,
        role=role,
        account_type=account_type,
    )

    json_response = success_response(
        data={
            "accessToken": access_token,
            "user": user_payload,
        },
        message="Đăng nhập thành công.",
    )
    _set_auth_cookies(json_response, access_token=access_token, refresh_token=refresh_token)
    return json_response


@router.post("/refresh")
def refresh_token_endpoint(request: Request, body: RefreshRequest | None = None):
    """
    Cấp mới Access Token khi token cũ hết hạn (15 phút) thông qua Refresh Token hợp lệ (7 ngày).
    Đọc Refresh Token từ HttpOnly Cookie hoặc request body.
    """
    # Step 1: Đọc từ HttpOnly Cookie hoặc payload body
    token = request.cookies.get("refreshToken") or request.cookies.get("refresh_token")
    if not token and body and body.refreshToken:
        token = body.refreshToken

    if not token:
        return error_response(
            message="Không tìm thấy refresh token. Vui lòng đăng nhập lại.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    # Step 2: Giải mã và xác thực refresh token
    payload = verify_token(token, expected_type="refresh")
    if not payload:
        return error_response(
            message="Refresh token không hợp lệ hoặc đã hết hạn.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    user_id = payload.get("sub")
    if not user_id:
        return error_response(
            message="Token không chứa định danh người dùng.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    # Step 3: Kiểm tra người dùng còn tồn tại trong DB
    try:
        user = DatabaseService.get_user_by_id(user_id)
    except DatabaseError as exc:
        return _handle_database_error(exc, "refresh.get_user_by_id")

    if not user:
        return error_response(
            message="Người dùng không còn tồn tại trên hệ thống.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    # Step 4: Tạo Access Token mới
    role = user.get("role", "student")
    account_type = user.get("account_type", "registered")
    email = user.get("email", "")
    full_name = user.get("full_name") or email

    new_access_token = create_access_token(
        user_id=user_id,
        email=email,
        role=role,
        account_type=account_type,
    )

    user_payload = _build_user_payload(
        user_id=user_id,
        email=email,
        full_name=full_name,
        role=role,
        account_type=account_type,
    )

    json_response = success_response(
        data={
            "accessToken": new_access_token,
            "user": user_payload,
        },
        message="Làm mới token thành công.",
    )
    _set_auth_cookies(json_response, access_token=new_access_token)
    return json_response


@router.get("/me")
def get_current_user_profile(current_user: Annotated[dict, Depends(get_current_user)]):
    """
    Trả về thông tin hồ sơ của tài khoản đang đăng nhập trong phiên làm việc hiện tại.
    """
    user_id = current_user.get("id")
    if not user_id:
        return error_response(
            message="Không tìm thấy định danh người dùng.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    try:
        db_user = DatabaseService.get_user_by_id(user_id)
    except DatabaseError as exc:
        return _handle_database_error(exc, "me.get_user_by_id")

    if not db_user:
        return error_response(
            message="Người dùng không tồn tại.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    user_payload = _build_user_payload(
        user_id=db_user["id"],
        email=db_user.get("email"),
        full_name=db_user.get("full_name"),
        role=db_user.get("role", "student"),
        account_type=db_user.get("account_type", "registered"),
    )

    return success_response(
        data={"user": user_payload},
        message="Lấy thông tin tài khoản thành công.",
    )


@router.post("/guest")
def login_as_guest():
    """
    Khởi tạo phiên học tập tức thì cho khách vãng lai (Guest Student)
    và lưu tài khoản + tiến độ mặc định vào Supabase để đảm bảo toàn vẹn khóa ngoại.
    """
    guest_id = str(uuid.uuid4())
    guest_email = f"guest_{guest_id[:8]}@offbyone.local"
    role = "student"
    account_type = "guest"
    full_name = "Guest Student"

    guest_user_data = {
        "id": guest_id,
        "email": guest_email,
        "full_name": full_name,
        "password_hash": None,
        "role": role,
        "account_type": account_type,
    }

    try:
        created_guest = DatabaseService.create_user_with_progress(guest_user_data)
    except DatabaseError as exc:
        return _handle_database_error(exc, "guest.create_user_with_progress")

    if not created_guest:
        return error_response(
            message="Không thể khởi tạo phiên khách trên cơ sở dữ liệu.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    persisted_id = created_guest.get("id") or guest_id
    persisted_email = created_guest.get("email") or guest_email
    persisted_role = created_guest.get("role") or role
    persisted_account_type = created_guest.get("account_type") or account_type
    persisted_full_name = created_guest.get("full_name") or full_name

    access_token = create_access_token(
        user_id=persisted_id,
        email=persisted_email,
        role=persisted_role,
        account_type=persisted_account_type,
    )

    user_payload = _build_user_payload(
        user_id=persisted_id,
        email=persisted_email,
        full_name=persisted_full_name,
        role=persisted_role,
        account_type=persisted_account_type,
    )

    json_response = success_response(
        data={
            "accessToken": access_token,
            "user": user_payload,
        },
        message="Khởi tạo phiên khách thành công.",
    )
    _set_auth_cookies(json_response, access_token=access_token)
    return json_response
