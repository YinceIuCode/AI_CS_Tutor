from __future__ import annotations

import hashlib
import hmac
import json
import logging
from pathlib import Path
import secrets
import threading
import time
from typing import Any

from modules.common.config import API_DIR, settings
from modules.common.error import ConfigurationError

logger = logging.getLogger(__name__)

_OTP_STORE_PATH = API_DIR / "runtime" / "otp_store.json"
_OTP_MAX_ATTEMPTS = 5
_LOCK = threading.Lock()
_RECORDS: dict[str, dict[str, Any]] | None = None


def _store_key(purpose: str, email: str) -> str:
    return f"{purpose.strip().lower()}:{email.strip().lower()}"


def _hash_otp(purpose: str, email: str, code: str, salt: str) -> str:
    raw_secret = (settings.api_jwt_key or settings.gmail_client_secret or "").strip()
    if not raw_secret:
        raise ConfigurationError("API_JWT_KEY must be configured for OTP hashing.")
    secret = raw_secret.encode("utf-8")
    msg = f"{purpose.strip().lower()}:{email.strip().lower()}:{salt}:{code.strip()}".encode("utf-8")
    return hmac.new(secret, msg, hashlib.sha256).hexdigest()


def _load_records_unlocked() -> dict[str, dict[str, Any]]:
    global _RECORDS
    if _RECORDS is not None:
        return _RECORDS
    _RECORDS = {}
    if _OTP_STORE_PATH.exists():
        try:
            raw = json.loads(_OTP_STORE_PATH.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                _RECORDS = {
                    str(k): v for k, v in raw.items() if isinstance(v, dict)
                }
        except Exception as exc:
            logger.warning("Could not load OTP store from %s: %s", _OTP_STORE_PATH, exc)
            _RECORDS = {}
    return _RECORDS


def _save_records_unlocked(records: dict[str, dict[str, Any]]) -> None:
    try:
        _OTP_STORE_PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = _OTP_STORE_PATH.with_suffix(".tmp")
        tmp_path.write_text(json.dumps(records), encoding="utf-8")
        tmp_path.replace(_OTP_STORE_PATH)
    except Exception as exc:
        logger.warning("Could not persist OTP store to %s: %s", _OTP_STORE_PATH, exc)


def _prune_expired_unlocked(records: dict[str, dict[str, Any]], now: float) -> None:
    expired_keys = [
        k for k, v in records.items() if float(v.get("expires_at", 0)) <= now
    ]
    for key in expired_keys:
        records.pop(key, None)


def get_resend_cooldown_remaining(purpose: str, email: str) -> int:
    cooldown = max(1, int(settings.otp_resend_cooldown_seconds or 60))
    now = time.time()
    key = _store_key(purpose, email)
    with _LOCK:
        records = _load_records_unlocked()
        _prune_expired_unlocked(records, now)
        rec = records.get(key)
        if not rec:
            return 0
        elapsed = now - float(rec.get("sent_at", 0))
        if elapsed < cooldown:
            return max(1, int(cooldown - elapsed))
        return 0


def issue_otp(purpose: str, email: str) -> tuple[str, int]:
    ttl = max(60, int(settings.otp_ttl_seconds or 600))
    now = time.time()
    code = f"{secrets.randbelow(1_000_000):06d}"
    salt = secrets.token_hex(8)
    key = _store_key(purpose, email)

    with _LOCK:
        records = _load_records_unlocked()
        _prune_expired_unlocked(records, now)
        records[key] = {
            "hash": _hash_otp(purpose, email, code, salt),
            "salt": salt,
            "sent_at": now,
            "expires_at": now + ttl,
            "attempts": 0,
        }
        _save_records_unlocked(records)

    return code, ttl


def clear_otp(purpose: str, email: str) -> None:
    key = _store_key(purpose, email)
    with _LOCK:
        records = _load_records_unlocked()
        if key in records:
            records.pop(key, None)
            _save_records_unlocked(records)


def verify_otp(purpose: str, email: str, code: str) -> tuple[bool, str]:
    normalized_code = code.strip()
    if len(normalized_code) != 6 or not normalized_code.isdigit():
        return False, "Please enter a valid 6-digit verification code."

    now = time.time()
    key = _store_key(purpose, email)

    with _LOCK:
        records = _load_records_unlocked()
        rec = records.get(key)
        if not rec:
            return False, "No active verification code found. Please request a new code."

        if float(rec.get("expires_at", 0)) <= now:
            records.pop(key, None)
            _save_records_unlocked(records)
            return False, "Verification code has expired. Please request a new code."

        attempts = int(rec.get("attempts", 0))
        if attempts >= _OTP_MAX_ATTEMPTS:
            records.pop(key, None)
            _save_records_unlocked(records)
            return False, "Too many incorrect attempts. Please request a new verification code."

        expected_hash = str(rec.get("hash", ""))
        salt = str(rec.get("salt", ""))
        actual_hash = _hash_otp(purpose, email, normalized_code, salt)

        if not hmac.compare_digest(expected_hash, actual_hash):
            rec["attempts"] = attempts + 1
            remaining = _OTP_MAX_ATTEMPTS - rec["attempts"]
            if remaining <= 0:
                records.pop(key, None)
                _save_records_unlocked(records)
                return False, "Too many incorrect attempts. Please request a new verification code."
            _save_records_unlocked(records)
            return False, f"Incorrect verification code. {remaining} attempt(s) remaining."

        records.pop(key, None)
        _save_records_unlocked(records)
        return True, "Verification successful."
