from __future__ import annotations

import logging
from typing import Any

from scripts.dsa_scraper.schema import ScrapedDSAProblem
from services.database.client import _create_supabase_client

logger = logging.getLogger(__name__)


def upsert_problems_to_supabase(
    problems: list[ScrapedDSAProblem],
    *,
    table_name: str = "problem_bank",
    client: Any | None = None,
) -> int:
    if not problems:
        return 0

    sb = client or _create_supabase_client()
    if sb is None:
        raise RuntimeError(
            "Supabase client unavailable. Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in api/.env."
        )

    rows = [problem.to_db_row() for problem in problems]
    response = sb.table(table_name).upsert(rows, on_conflict="id").execute()
    data = getattr(response, "data", None)
    return len(data) if isinstance(data, list) else len(rows)
