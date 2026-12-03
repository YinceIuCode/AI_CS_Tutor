"""Password hashing, JWT issuing/validation and login rate limiting."""

from __future__ import annotations

import ipaddress
import threading
import time
import uuid
from typing import Any

import bcrypt
import jwt
from fastapi import Request

from modules.common.config import settings
from modules.common.error import ConfigurationError

# Valid bcrypt hash of an unguessable dummy value.  It is used to keep the
# response time of "unknown user" and "wrong password" comparable.
DUMMY_BCRYPT_HASH = "$2b$12$ETORPdC2HyFZz68EcVgaY.z9fKMPqRVykALbqrAJrc5lrtnCM1ULC"
_BCRYPT_ROUNDS = 12
_MAX_BCRYPT_BYTES = 72
JWT_SECRET_KEY: str | None = None
JWT_ALGORITHM: str | None = None


def _jwt_key() -> str:
    key = JWT_SECRET_KEY if JWT_SECRET_KEY is not None else settings.api_jwt_key
    if not key:
        raise ConfigurationError("API_JWT_KEY is not configured")
    return key


def _jwt_algorithm() -> str:
    return JWT_ALGORITHM if JWT_ALGORITHM is not None else settings.api_jwt_algorithm


def hash_password(plain_password: str) -> str:
    """Hash a password with bcrypt (cost 12)."""
    password_bytes = plain_password.encode("utf-8")
    if len(password_bytes) > _MAX_BCRYPT_BYTES:
        raise ValueError("Password must not exceed 72 UTF-8 bytes")
    salt = bcrypt.gensalt(rounds=_BCRYPT_ROUNDS)
    return bcrypt.hashpw(password_bytes, salt).decode("utf-8")


def is_bcrypt_hash(hash_str: str) -> bool:
    """Return True when *hash_str* looks like a bcrypt hash."""
    return bool(hash_str) and hash_str.startswith(("$2a$", "$2b$", "$2y$"))


def verify_password_internal(
    plain_password: str, stored_hash: str
) -> tuple[bool, bool]:
    """Verify a password and report whether the stored hash should be upgraded.

    Returns ``(is_valid, needs_upgrade)``.  Legacy demo hashes are accepted once
    and marked for upgrade; plaintext storage is deliberately not supported.
    """
    if not stored_hash:
        return False, False

    if is_bcrypt_hash(stored_hash):
        try:
            is_valid = bcrypt.checkpw(
                plain_password.encode("utf-8"),
                stored_hash.encode("utf-8"),
            )
        except (ValueError, TypeError):
            return False, False
        return is_valid, False

    # Legacy demo format used by the seeded accounts:
    # ``offbyone_demo_hash::password`` or ``offbyone_demo_hash::email::password``.
    if stored_hash.startswith("offbyone_demo_hash::"):
        expected_raw = stored_hash.split("::")[-1]
        return plain_password == expected_raw, plain_password == expected_raw

    return False, False


def verify_password_with_timing_mitigation(
    plain_password: str,
    stored_hash: str | None,
) -> tuple[bool, bool]:
    """Verify a password while keeping unknown-user timing comparable."""
    if stored_hash is None:
        try:
            bcrypt.checkpw(
                plain_password.encode("utf-8"),
                DUMMY_BCRYPT_HASH.encode("utf-8"),
            )
        except (ValueError, TypeError):
            pass
        return False, False

    return verify_password_internal(plain_password, stored_hash)


# ====================================================================
# JWT tokens
# ====================================================================


def create_access_token(
    user_id: str,
    email: str,
    role: str,
    account_type: str = "registered",
) -> str:
    """Create a short-lived access token."""
    now = int(time.time())
    payload: dict[str, Any] = {
        "sub": user_id,
        "email": email,
        "role": role,
        "accountType": account_type,
        "type": "access",
        "jti": uuid.uuid4().hex,
        "iat": now,
        "exp": now + settings.api_access_token_ttl_seconds,
    }
    return jwt.encode(payload, _jwt_key(), algorithm=settings.api_jwt_algorithm)


def create_refresh_token(user_id: str) -> str:
    """Create a long-lived refresh token."""
    now = int(time.time())
    payload: dict[str, Any] = {
        "sub": user_id,
        "type": "refresh",
        "jti": uuid.uuid4().hex,
        "iat": now,
        "exp": now + settings.api_refresh_token_ttl_seconds,
    }
    return jwt.encode(payload, _jwt_key(), algorithm=settings.api_jwt_algorithm)


def verify_token(token: str, expected_type: str | None = None) -> dict[str, Any] | None:
    """Decode and validate a JWT, returning ``None`` when it is not usable."""
    if not token:
        return None

    try:
        key = _jwt_key()
    except ConfigurationError:
        return None

    try:
        payload: dict[str, Any] = jwt.decode(
            token,
            key,
            algorithms=[settings.api_jwt_algorithm],
            options={"require": ["exp", "iat", "sub"]},
        )
    except jwt.PyJWTError:
        return None

    if expected_type is not None and payload.get("type") != expected_type:
        return None
    if not payload.get("sub"):
        return None
    return payload


# ====================================================================
# Login rate limiting
# ====================================================================


class LoginRateLimiter:
    """Thread-safe in-memory brute-force limiter keyed by ``ip:email``.

    The limiter is intentionally process-local.  A multi-process deployment
    must replace it with a shared store (Redis) to enforce limits globally.
    """

    def __init__(self) -> None:
        self._records: dict[str, dict[str, Any]] = {}
        self._lock = threading.Lock()

    @staticmethod
    def _get_key(ip: str, email: str) -> str:
        return f"{ip.strip()}:{email.strip().lower()}"

    def _prune_locked(self, now: float) -> None:
        """Drop records whose lock has expired to bound memory use."""
        expired = [
            key
            for key, record in self._records.items()
            if record.get("locked_until", 0) <= now and record.get("failures", 0) == 0
        ]
        for key in expired:
            del self._records[key]

    def check(self, ip: str, email: str) -> tuple[bool, int]:
        """Return ``(is_allowed, remaining_lock_seconds)``."""
        key = self._get_key(ip, email)
        now = time.time()
        with self._lock:
            record = self._records.get(key)
            if not record:
                return True, 0
            locked_until = record.get("locked_until", 0)
            if now < locked_until:
                return False, int(locked_until - now) + 1
            return True, 0

    def record_failure(self, ip: str, email: str) -> tuple[int, int]:
        """Record a failed login and return ``(failures, lock_seconds_applied)``."""
        key = self._get_key(ip, email)
        now = time.time()
        with self._lock:
            self._prune_locked(now)
            record = self._records.setdefault(key, {"failures": 0, "locked_until": 0.0})
            record["failures"] += 1
            failures = int(record["failures"])

            lock_seconds = 0
            if failures >= settings.api_login_max_failures:
                lock_seconds = settings.api_login_lock_seconds
            elif failures >= 3:
                lock_seconds = min(30, settings.api_login_lock_seconds)

            if lock_seconds > 0:
                record["locked_until"] = now + lock_seconds
            return failures, lock_seconds

    def record_success(self, ip: str, email: str) -> None:
        """Clear failures for a successful login."""
        key = self._get_key(ip, email)
        with self._lock:
            self._records.pop(key, None)

    def reset(self) -> None:
        """Clear all limiter state (used by tests)."""
        with self._lock:
            self._records.clear()


login_limiter = LoginRateLimiter()


def get_client_ip(request: Request) -> str:
    """Return the client IP, trusting proxy headers only when configured."""
    if settings.api_trust_proxy_headers:
        forwarded_for = request.headers.get("x-forwarded-for")
        if forwarded_for:
            candidate = forwarded_for.split(",")[0].strip()
            if _is_valid_ip(candidate):
                return candidate
        real_ip = request.headers.get("x-real-ip")
        if real_ip and _is_valid_ip(real_ip.strip()):
            return real_ip.strip()

    if request.client and request.client.host:
        return request.client.host
    return "127.0.0.1"


def _is_valid_ip(value: str) -> bool:
    try:
        ipaddress.ip_address(value)
    except ValueError:
        return False
    return True


__all__ = [
    "DUMMY_BCRYPT_HASH",
    "LoginRateLimiter",
    "create_access_token",
    "create_refresh_token",
    "get_client_ip",
    "hash_password",
    "is_bcrypt_hash",
    "login_limiter",
    "verify_password_internal",
    "verify_password_with_timing_mitigation",
    "verify_token",
]
