#!/usr/bin/env python3
"""
One-time migration script: Re-hash legacy plaintext (`offbyone_demo_hash::`) and
broken legacy fallback hashes in the Supabase `users` table using `hash_password()`.

Also ensures the 3 Demo accounts (Student, Tutor, Admin) match the quick-fill
credentials configured in `web/` (`Demo1234`, `Tutor1234`, `Admin1234`).

Usage:
    python api/scripts/migrate_demo_hashes.py --dry-run
    python api/scripts/migrate_demo_hashes.py
"""

import argparse
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List

# Ensure `api/` is on sys.path regardless of working directory
API_DIR = Path(__file__).resolve().parent.parent
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

from modules.common.config import (  # noqa: E402
    SUPABASE_URL,
    SUPABASE_BACKEND_KEY,
    SUPABASE_SERVICE_ROLE_KEY,
)
from modules.authenticate.security import (  # noqa: E402
    HAS_BCRYPT,
    hash_password,
    verify_password,
)

# Canonical demo accounts matching the 3 Demo buttons in web/components/auth-modal.tsx
DEMO_ACCOUNTS: Dict[str, str] = {
    "student@offbyone.demo": "Demo1234",
    "tutor@offbyone.demo": "Tutor1234",
    "admin@offbyone.demo": "Admin1234",
}

LEGACY_PREFIX = "offbyone_demo_hash::"


def _rest_request(endpoint: str, method: str = "GET", body: Any = None) -> Any:
    url = f"{SUPABASE_URL.rstrip('/')}/rest/v1/{endpoint.lstrip('/')}"
    headers = {
        "apikey": SUPABASE_BACKEND_KEY,
        "Authorization": f"Bearer {SUPABASE_BACKEND_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)

    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Supabase HTTP {exc.code}: {detail}") from exc


def fetch_all_users() -> List[Dict[str, Any]]:
    rows = _rest_request("users?select=id,email,role,password_hash")
    if not isinstance(rows, list):
        raise RuntimeError("Unexpected response when fetching users from Supabase.")
    return rows


def update_user_hash(user_id: str, new_hash: str) -> bool:
    updated = _rest_request(
        f"users?id=eq.{user_id}",
        method="PATCH",
        body={"password_hash": new_hash},
    )
    return isinstance(updated, list) and len(updated) > 0


def mask_hash(hash_val: str) -> str:
    if not hash_val:
        return "<empty>"
    if hash_val.startswith(LEGACY_PREFIX):
        return f"{LEGACY_PREFIX}<REDACTED>"
    return f"{hash_val[:22]}..." if len(hash_val) > 22 else "<short>"


def migrate(dry_run: bool = False) -> int:
    algo = "bcrypt (cost=12)" if HAS_BCRYPT else "pbkdf2_sha256 (600,000 iters)"
    print("=" * 72)
    print("  OFFBYONE PASSWORD HASH MIGRATION")
    print("=" * 72)
    print(f"Supabase URL : {SUPABASE_URL}")
    print(f"Key Mode     : {'service_role' if SUPABASE_SERVICE_ROLE_KEY else 'publishable/anon (set SUPABASE_SERVICE_ROLE_KEY for RLS)'}")
    print(f"Hash Algo    : {algo}")
    print(f"Dry Run      : {dry_run}")
    print("-" * 72)

    users = fetch_all_users()
    print(f"Found {len(users)} user(s) in Supabase `users` table.\n")

    migrated_count = 0
    skipped_count = 0
    failed_count = 0

    for user in users:
        user_id = str(user.get("id", ""))
        email = str(user.get("email", "")).strip().lower()
        stored_hash = str(user.get("password_hash") or "")

        target_plaintext = None
        reason = None

        # 1. Legacy plaintext format: offbyone_demo_hash::<pass> or offbyone_demo_hash::<email>::<pass>
        if stored_hash.startswith(LEGACY_PREFIX):
            target_plaintext = stored_hash.split("::")[-1]
            reason = "legacy offbyone_demo_hash:: plaintext"

        # 2. Ensure the 3 Demo buttons in web/ are strictly synced and using a strong hash
        if email in DEMO_ACCOUNTS:
            canonical_pw = DEMO_ACCOUNTS[email]
            if target_plaintext is not None:
                target_plaintext = canonical_pw
                reason = "legacy offbyone_demo_hash:: + demo sync"
            elif not verify_password(canonical_pw, stored_hash):
                target_plaintext = canonical_pw
                reason = "demo account resync / broken legacy hash"

        if target_plaintext is None:
            print(f"[SKIP]    {email:<30} | {mask_hash(stored_hash)}")
            skipped_count += 1
            continue

        new_hash = hash_password(target_plaintext)

        if dry_run:
            print(f"[DRY-RUN] {email:<30} | {reason}")
            print(f"          old: {mask_hash(stored_hash)} -> new: {mask_hash(new_hash)}")
            migrated_count += 1
            continue

        try:
            ok = update_user_hash(user_id, new_hash)
            if ok:
                print(f"[UPDATED] {email:<30} | {reason} -> {mask_hash(new_hash)}")
                migrated_count += 1
            else:
                print(f"[FAILED]  {email:<30} | PATCH returned 0 rows (check RLS/service_role key)")
                failed_count += 1
        except Exception as exc:
            print(f"[ERROR]   {email:<30} | {exc}")
            failed_count += 1

    print("\n" + "-" * 72)
    print(f"Summary: {migrated_count} migrated, {skipped_count} skipped, {failed_count} failed.")
    if not HAS_BCRYPT:
        print(
            "[NOTE] `bcrypt` is not installed in this Python environment, so PBKDF2-HMAC-SHA256 "
            "(600,000 iterations) was used. To hash with bcrypt, install it via `pip install bcrypt` "
            "and re-run this script."
        )
    print("=" * 72)
    return 1 if failed_count > 0 else 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Migrate legacy offbyone_demo_hash:: passwords on Supabase.")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Preview changes without updating Supabase.",
    )
    args = parser.parse_args()
    return migrate(dry_run=args.dry_run)


if __name__ == "__main__":
    raise SystemExit(main())
