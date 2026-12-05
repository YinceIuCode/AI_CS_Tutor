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

from scripts.dsa_scraper.aoj_scraper import scrape_aoj  # noqa: E402
from scripts.dsa_scraper.schema import DEFAULT_AOJ_COURSES, ScrapedDSAProblem  # noqa: E402
from scripts.dsa_scraper.supabase_sync import (  # noqa: E402
    delete_problems_by_source,
    upsert_problems_to_supabase,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger(__name__)


def export_json_bank(problems: list[ScrapedDSAProblem], out_dir: Path) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    by_topic_dir = out_dir / "by_topic"
    by_topic_dir.mkdir(parents=True, exist_ok=True)

    for stale_file in by_topic_dir.glob("*.json"):
        stale_file.unlink()

    all_rows = [p.to_db_row() for p in problems]
    master_path = out_dir / "dsa_problems.json"
    master_path.write_text(
        json.dumps(all_rows, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    grouped: dict[str, list[dict]] = defaultdict(list)
    by_course: dict[str, int] = defaultdict(int)
    with_hidden = 0
    with_solution = 0

    for row in all_rows:
        grouped[row["topic_slug"]].append(row)
        by_course[row["course_code"]] += 1
        tcs = row.get("content", {}).get("testCases", [])
        if any(not tc.get("isPublic", True) for tc in tcs):
            with_hidden += 1
        if row.get("solution_code"):
            with_solution += 1

    for topic_slug, items in grouped.items():
        (by_topic_dir / f"{topic_slug}.json").write_text(
            json.dumps(items, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    summary = {
        "total": len(all_rows),
        "courses": dict(sorted(by_course.items())),
        "topics": {slug: len(items) for slug, items in sorted(grouped.items())},
        "with_hidden_tests": with_hidden,
        "with_solution_code": with_solution,
        "source": "aoj",
    }
    (out_dir / "summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return master_path


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Scrape AOJ DSA problems into JSON and sync directly to Supabase problem_bank."
    )
    parser.add_argument(
        "--courses",
        nargs="+",
        default=list(DEFAULT_AOJ_COURSES),
        help="AOJ course codes to scrape (default: ITP1 ALDS1 ITP2 DSL).",
    )
    parser.add_argument(
        "--limit-per-course",
        type=int,
        default=5,
        help="Diverse problems to scrape per course (0 = all problems, default: 5).",
    )
    parser.add_argument(
        "--max-hidden",
        type=int,
        default=6,
        help="Maximum hidden test cases per problem (default: 6).",
    )
    parser.add_argument(
        "--max-tc-bytes",
        type=int,
        default=65536,
        help="Maximum input/output byte size for each hidden test case (default: 65536).",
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
        default=0.25,
        help="Delay in seconds between problem scrapes (default: 0.25).",
    )
    parser.add_argument(
        "--table",
        default="problem_bank",
        help="Supabase target table name (default: problem_bank).",
    )
    parser.add_argument(
        "--replace-sources",
        nargs="*",
        default=["cses"],
        help="Existing problem sources to delete before upsert (default: cses).",
    )
    parser.add_argument(
        "--skip-db",
        action="store_true",
        help="Only export JSON files and skip Supabase sync.",
    )
    parser.add_argument(
        "--sync-only",
        action="store_true",
        help="Skip scraping and sync directly from existing JSON file in --out.",
    )
    args = parser.parse_args()

    if args.sync_only:
        master_path = args.out / "dsa_problems.json"
        raw_rows = json.loads(master_path.read_text(encoding="utf-8"))
        problems = [ScrapedDSAProblem.model_validate(row) for row in raw_rows]
        logger.info("Loaded %d problems from %s.", len(problems), master_path)
    else:
        logger.info(
            "Scraping up to %s problems per course from AOJ (%s)...",
            "all" if args.limit_per_course <= 0 else args.limit_per_course,
            ", ".join(args.courses),
        )
        problems = scrape_aoj(
            courses=args.courses,
            limit_per_course=args.limit_per_course,
            max_hidden=max(0, args.max_hidden),
            max_tc_bytes=max(1024, args.max_tc_bytes),
            delay_seconds=max(0.0, args.delay),
        )
        logger.info("Scraped %d valid problems.", len(problems))
        master_path = export_json_bank(problems, args.out)
        logger.info("Exported JSON bank to %s", master_path)

    if args.skip_db:
        logger.info("Skipping Supabase sync (--skip-db).")
        return 0

    try:
        for old_source in args.replace_sources:
            deleted = delete_problems_by_source(old_source, table_name=args.table)
            logger.info("Deleted %d old '%s' rows from '%s'.", deleted, old_source, args.table)
        upserted = upsert_problems_to_supabase(problems, table_name=args.table)
        logger.info("Upserted %d AOJ rows into Supabase table '%s'.", upserted, args.table)
    except Exception as exc:
        logger.error("Supabase sync failed: %s", exc)
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
