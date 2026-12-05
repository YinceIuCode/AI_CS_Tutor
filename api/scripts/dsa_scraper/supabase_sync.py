from __future__ import annotations

import logging
from typing import Any

from scripts.dsa_scraper.schema import ScrapedDSAProblem
from services.database.client import _create_supabase_client

logger = logging.getLogger(__name__)


def delete_problems_by_source(
    source: str,
    *,
    table_name: str = "problem_bank",
    client: Any | None = None,
) -> int:
    sb = client or _create_supabase_client()
    if sb is None:
        raise RuntimeError(
            "Supabase client unavailable. Check SUPABASE_URL and SUPABASE_KEY in api/.env."
        )

    response = sb.table(table_name).delete().eq("source", source).execute()
    data = getattr(response, "data", None)
    return len(data) if isinstance(data, list) else 0


def upsert_problems_to_supabase(
    problems: list[ScrapedDSAProblem],
    *,
    table_name: str = "problem_bank",
    client: Any | None = None,
    batch_size: int = 15,
) -> int:
    if not problems:
        return 0

    sb = client or _create_supabase_client()
    if sb is None:
        raise RuntimeError(
            "Supabase client unavailable. Check SUPABASE_URL and SUPABASE_KEY in api/.env."
        )

    rows = [problem.to_db_row() for problem in problems]
    total_upserted = 0
    step = max(1, batch_size)
    for start in range(0, len(rows), step):
        batch = rows[start : start + step]
        response = sb.table(table_name).upsert(batch, on_conflict="id").execute()
        data = getattr(response, "data", None)
        total_upserted += len(data) if isinstance(data, list) else len(batch)
    return total_upserted
