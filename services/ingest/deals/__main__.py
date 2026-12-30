"""Price drop batch.

python -m deals --scope collected     TL stores collected in the browser (cheap, hourly)
python -m deals --scope feed          feed stores (scans recent `price_point`, daily)
python -m deals --scope collected --dry-run
"""

from __future__ import annotations

import argparse
from collections import Counter
from datetime import UTC, datetime

from db import job_run
from db.connection import connect
from deals.pipeline import Report, run


def _print(report: Report) -> None:
    print(f"uygun urun  {len(report.rows)}")
    for field in ("currency", "category_key", "method", "merchant_id"):
        counts = Counter(row[field] for row in report.rows)
        print(f"  {field:<13}{dict(counts.most_common())}")


def main() -> None:
    parser = argparse.ArgumentParser(prog="deals")
    parser.add_argument("--scope", choices=("collected", "feed"), required=True)
    parser.add_argument("--dry-run", action="store_true", help="hicbir sey yazma, sayilari bas")
    args = parser.parse_args()
    collected = args.scope == "collected"

    if args.dry_run:
        with connect() as conn:
            _print(run(conn, collected=collected, now=datetime.now(UTC), dry_run=True))
        return
    with job_run.track(f"price_drops_{args.scope}") as tracked, connect() as conn:
        report = run(conn, collected=collected, now=datetime.now(UTC))
        tracked.detail.update(eligible=len(report.rows), written=report.written)
        _print(report)


if __name__ == "__main__":
    main()
