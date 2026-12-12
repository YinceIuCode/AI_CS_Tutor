from __future__ import annotations

import logging
import uuid

from modules.authenticate.security import hash_password
from modules.common.config import settings
from services.database import DatabaseService

logger = logging.getLogger(__name__)


def sync_admin_account() -> bool:
    """Sync or bootstrap the Admin account from ADMIN_EMAIL / ADMIN_PASSWORD on startup."""
    admin_email = (settings.admin_email or "").strip().lower()
    admin_password = settings.admin_password or ""

    if not admin_email or not admin_password:
        logger.info("ADMIN_EMAIL or ADMIN_PASSWORD not configured; skipping admin account sync.")
        return False

    try:
        password_hash = hash_password(admin_password)
    except ValueError as exc:
        logger.warning("ADMIN_PASSWORD is invalid and could not be hashed: %s", exc)
        return False

    try:
        existing = DatabaseService.get_user_by_email(admin_email)
        if not existing:
            existing = DatabaseService.get_first_admin_user()

        if existing:
            user_id = str(existing.get("id") or "")
            if not user_id:
                logger.warning("Found Admin record without id; skipping update.")
                return False

            updated = DatabaseService.update_user_admin_credentials(
                user_id,
                email=admin_email,
                password_hash=password_hash,
            )
            DatabaseService.mark_user_verified(user_id)
            if updated:
                logger.info(
                    "Synchronized existing Admin account in place (id=%s, email=%s).",
                    user_id,
                    admin_email,
                )
            else:
                logger.warning("Admin credential update returned False for id=%s.", user_id)
            return updated

        new_admin_id = str(uuid.uuid4())
        created = DatabaseService.create_user_with_progress(
            {
                "id": new_admin_id,
                "email": admin_email,
                "full_name": (settings.admin_full_name or "OffByOne Admin").strip()
                or "OffByOne Admin",
                "password_hash": password_hash,
                "role": "admin",
                "account_type": "registered",
            },
            unverified=False,
        )
        if not created:
            logger.warning("Failed to create Admin account for %s.", admin_email)
            return False

        persisted_id = str(created.get("id") or new_admin_id)
        DatabaseService.mark_user_verified(persisted_id)
        logger.info(
            "Bootstrapped new Admin account (id=%s, email=%s).",
            persisted_id,
            admin_email,
        )
        return True
    except Exception as exc:
        logger.warning("Admin account sync skipped due to error: %s", exc)
        return False
