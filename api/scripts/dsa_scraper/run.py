from __future__ import annotations

import argparse
import json
import logging
import sys
from collections import defaultdict
from pathlib import Path

API_ROOT = Path(__file__).resolve().parents[2]
if str(API_ROOT) not in sys.path:
    sys.path.insert(0, str(API_ROOT))

from scripts.dsa_scraper.cses_scraper import scrape_cses  # noqa: E402
from scripts.dsa_scraper.schema import CORE_DSA_TOPICS, ScrapedDSAProblem  # noqa: E402
from scripts.dsa_scraper.supabase_sync import upsert_problems_to_supabase  # noqa: E402

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger(__name__)


def export_json_bank(problems: list[ScrapedDSAProblem], out_dir: Path) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    by_topic_dir = out_dir / "by_topic"
    by_topic_dir.mkdir(parents=True, exist_ok=True)

    all_rows = [p.to_db_row() for p in problems]
    master_path = out_dir / "dsa_problems.json"
    master_path.write_text(
        json.dumps(all_rows, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    grouped: dict[str, list[dict]] = defaultdict(list)
    for row in all_rows:
        grouped[row["topic_slug"]].append(row)

    for topic_slug, items in grouped.items():
        (by_topic_dir / f"{topic_slug}.json").write_text(
            json.dumps(items, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    summary = {
        "total": len(all_rows),
        "topics": {slug: len(items) for slug, items in sorted(grouped.items())},
        "source": "cses",
    }
    (out_dir / "summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return master_path


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Scrape CSES DSA problems into JSON and upsert to Supabase problem_bank."
    )
    parser.add_argument(
        "--limit-per-topic",
        type=int,
        default=4,
        help="Number of problems to scrape per DSA topic (default: 4).",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("NghiaTran/dsa_bank"),
        help="Output directory for JSON files (default: NghiaTran/dsa_bank).",
    )
    parser.add_argument(
        "--delay",
        type=float,
        default=0.8,
        help="Delay in seconds between HTTP requests (default: 0.8).",
    )
    parser.add_argument(
        "--table",
        default="problem_bank",
        help="Supabase target table name (default: problem_bank).",
    )
    parser.add_argument(
        "--skip-db",
        action="store_true",
        help="Only export JSON files and skip Supabase upsert.",
    )
    args = parser.parse_args()

    logger.info("Scraping up to %d problems per topic from CSES...", args.limit_per_topic)
    problems = scrape_cses(
        topics=CORE_DSA_TOPICS,
        limit_per_topic=max(1, args.limit_per_topic),
        delay_seconds=max(0.0, args.delay),
    )
    logger.info("Scraped %d valid problems.", len(problems))

    master_path = export_json_bank(problems, args.out)
    logger.info("Exported JSON bank to %s", master_path)

    if args.skip_db:
        logger.info("Skipping Supabase upsert (--skip-db).")
        return 0

    try:
        upserted = upsert_problems_to_supabase(problems, table_name=args.table)
        logger.info("Upserted %d rows into Supabase table '%s'.", upserted, args.table)
    except Exception as exc:
        logger.error("Supabase upsert failed: %s", exc)
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
