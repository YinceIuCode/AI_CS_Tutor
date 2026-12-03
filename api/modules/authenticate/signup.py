from datetime import datetime, timezone
import logging
import re
import uuid

from fastapi import APIRouter, status

from modules.authenticate.login import (
    _build_user_payload,
    _handle_database_error,
    _set_auth_cookies,
)
from modules.authenticate.security import (
    create_access_token,
    create_refresh_token,
    hash_password,
)
from modules.common.request import SignupRequest
from modules.common.response import error_response, success_response
from services.database import (
    DatabaseError,
    DatabaseService,
    DuplicateRecordError,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])

EMAIL_REGEX = re.compile(r"^[\w\.-]+@([\w\.-]+\.)+[\w-]{2,}$")
CURRENT_POLICY_VERSION = "v1.0"


@router.post("/register")
@router.post("/signup")
def signup(request: SignupRequest):
    """
    Xử lý đăng ký tài khoản người dùng mới:
    1. Validate dữ liệu đầu vào (fullName, email hợp lệ, độ dài mật khẩu >= 8, confirmPassword khớp).
    2. Kiểm tra email đã tồn tại hay chưa.
    3. Mã hóa mật khẩu bằng bcrypt.
    4. Tạo đồng bộ bản ghi tài khoản (public.users) và tiến độ rỗng (public.user_progress).
    5. Tạo cặp Token kép (Access Token 15 phút, Refresh Token 7 ngày) và set HttpOnly Cookie.
    6. Trả về thông tin user và accessToken theo định dạng chuẩn của frontend.
    """
    # ---------------------------------------------------------
    # Bước 1: Validate dữ liệu đầu vào
    # ---------------------------------------------------------
    full_name = request.fullName.strip()
    if not full_name:
        return error_response(
            message="Họ và tên không được để trống.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    email = request.email.strip().lower()
    if not email or not EMAIL_REGEX.match(email):
        return error_response(
            message="Địa chỉ email không hợp lệ.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    password = request.password
    if len(password) < 8:
        return error_response(
            message="Mật khẩu phải có tối thiểu 8 ký tự.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    if request.confirmPassword is not None and request.confirmPassword != password:
        return error_response(
            message="Mật khẩu xác nhận không trùng khớp.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    if request.policy_accepted is not True:
        return error_response(
            message="You must accept the Terms of Service and Shared Knowledge Policy to register.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    # ---------------------------------------------------------
    # Bước 2: Kiểm tra email đã tồn tại chưa
    # ---------------------------------------------------------
    try:
        existing_user = DatabaseService.get_user_by_email(email)
    except DatabaseError as exc:
        return _handle_database_error(exc, "signup.get_user_by_email")

    if existing_user:
        return error_response(
            message="Email này đã được sử dụng. Vui lòng chọn email khác hoặc đăng nhập.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    # ---------------------------------------------------------
    # Bước 3: Mã hóa mật khẩu & chuẩn bị dữ liệu
    # ---------------------------------------------------------
    new_user_id = str(uuid.uuid4())
    pw_hash = hash_password(password)
    policy_version = (request.policy_version or CURRENT_POLICY_VERSION).strip() or CURRENT_POLICY_VERSION
    policy_accepted_at = datetime.now(timezone.utc).isoformat()

    new_user_data = {
        "id": new_user_id,
        "email": email,
        "full_name": full_name,
        "password_hash": pw_hash,
        "role": "student",
        "account_type": "registered",
        "policy_accepted_at": policy_accepted_at,
        "policy_version": policy_version,
    }

    # ---------------------------------------------------------
    # Bước 4: Lưu user và khởi tạo user_progress đồng bộ (kèm rollback bù trừ)
    # ---------------------------------------------------------
    try:
        created_user = DatabaseService.create_user_with_progress(new_user_data)
    except DuplicateRecordError:
        return error_response(
            message="Email này đã được sử dụng. Vui lòng chọn email khác hoặc đăng nhập.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    except DatabaseError as exc:
        return _handle_database_error(exc, "signup.create_user_with_progress")

    if not created_user:
        return error_response(
            message="Không thể tạo tài khoản trên cơ sở dữ liệu. Vui lòng thử lại sau.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    user_id = created_user.get("id") or new_user_id

    # ---------------------------------------------------------
    # Bước 5: Cấp cặp JWT Tokens & Thiết lập HttpOnly Cookie
    # ---------------------------------------------------------
    access_token = create_access_token(
        user_id=user_id,
        email=email,
        role="student",
        account_type="registered",
    )
    refresh_token = create_refresh_token(user_id=user_id)

    # ---------------------------------------------------------
    # Bước 6: Trả về kết quả cho Frontend (HTTP 201 Created)
    # ---------------------------------------------------------
    user_payload = _build_user_payload(
        user_id=user_id,
        email=email,
        full_name=full_name,
        role="student",
        account_type="registered",
    )

    json_response = success_response(
        data={
            "accessToken": access_token,
            "user": user_payload,
        },
        message="Đăng ký tài khoản thành công.",
        status_code=status.HTTP_201_CREATED,
    )
    _set_auth_cookies(json_response, access_token=access_token, refresh_token=refresh_token)
    return json_response
