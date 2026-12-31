"""python -m collect.stores index|run|status

`CRAWL_STORES` (comma separated slugs, or `*`) is the switch: empty means nothing is requested.
A store also needs `collection_source.enabled`.
"""

from __future__ import annotations

import argparse
import logging
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import psycopg

from collect.stores.config import STORES, Store
from collect.stores.crawl import BatchResult, crawl_store, pause, paused, remaining_today
from collect.stores.demand import process_demand
from collect.stores.index import Blocked, index_store
from collect.stores.net import StoreClient
from db import job_run
from db.connection import database_url
from platforms import registry

logger = logging.getLogger(__name__)

REINDEX_AFTER = "24 hours"
LOCK = "SELECT pg_try_advisory_lock(hashtextextended('store_crawl:' || %s, 0))"


def enabled_stores() -> list[Store]:
    raw = os.environ.get("CRAWL_STORES", "").strip()
    if raw == "*":
        return list(STORES.values())
    names = [name.strip() for name in raw.split(",") if name.strip()]
    unknown = [name for name in names if name not in STORES]
    if unknown:
        logger.warning("unknown stores in CRAWL_STORES: %s", ",".join(unknown))
    return [STORES[name] for name in names if name in STORES]


def connect() -> psycopg.Connection:
    return psycopg.connect(
        database_url("DATABASE_URL"), autocommit=True, application_name="arilla-ingest:store_crawl"
    )


def ensure_merchant(conn: psycopg.Connection, slug: str) -> None:
    merchant = registry.ALL[slug].merchant
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """INSERT INTO merchant (slug, name, domain, source_type)
               VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING""",
            (slug, merchant.name, merchant.domain, merchant.source_type),
        )


def index_due(conn: psycopg.Connection, slug: str) -> bool:
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """SELECT 1 FROM crawl_store
                WHERE source = %s AND indexed_at > now() - %s::interval""",
            (slug, REINDEX_AFTER),
        )
        return cur.fetchone() is None


def work(store: Store, batch: int, *, index_only: bool = False) -> BatchResult:
    """One store, one connection, one lock: two processes never read the same store at once."""
    result = BatchResult(store.slug)
    with connect() as conn, StoreClient(store) as client:
        locked = conn.execute(LOCK, (store.slug,)).fetchone()
        if not locked or not locked[0]:
            result.stopped = "locked"
            return result
        if remaining_today(conn, store.slug) is None:
            result.stopped = "source_disabled"
            return result
        ensure_merchant(conn, store.slug)
        if paused(conn, store.slug) is None and (index_only or index_due(conn, store.slug)):
            try:
                logger.info("%s: %d addresses indexed", store.slug, index_store(conn, client))
            except Blocked as error:
                pause(conn, store.slug, str(error))
        if index_only:
            return result
        return crawl_store(conn, client, batch)


def run(stores: list[Store], batch: int, *, index_only: bool = False) -> int:
    if not stores:
        logger.info("CRAWL_STORES is empty: nothing to do")
        return 0
    with job_run.track("store_crawl") as record:
        if not index_only:
            with connect() as conn:
                logger.info(
                    "demand: %d addresses queued",
                    process_demand(conn, [store.slug for store in stores]),
                )
        results: list[BatchResult] = []
        failed: list[str] = []
        with ThreadPoolExecutor(max_workers=len(stores)) as pool:
            futures = {
                pool.submit(work, store, batch, index_only=index_only): store.slug
                for store in stores
            }
            for future, slug in futures.items():
                try:
                    results.append(future.result())
                except Exception:  # noqa: BLE001 - one store must not stop the others
                    logger.exception("%s: batch failed", slug)
                    failed.append(slug)
        for result in results:
            logger.info(
                "%s: requested=%d collected=%d failed=%d stopped=%s",
                result.source,
                result.requested,
                result.collected,
                result.failed,
                result.stopped,
            )
        record.detail = {
            "requested": sum(r.requested for r in results),
            "collected": sum(r.collected for r in results),
            "failed": sum(r.failed for r in results),
            "stopped": ",".join(f"{r.source}:{r.stopped}" for r in results if r.stopped),
            "crashed": ",".join(failed),
        }
        record.status = "partial" if failed else "success"
    return 1 if failed else 0


def status() -> int:
    with connect() as conn:
        rows = conn.execute(
            """SELECT s.source, s.enabled, c.paused_until, c.pause_reason, c.indexed_at,
                      (SELECT count(*) FROM crawl_url u WHERE u.source = s.source),
                      (SELECT count(*) FROM crawl_url u
                        WHERE u.source = s.source AND u.last_outcome = 'ok')
                 FROM collection_source s LEFT JOIN crawl_store c ON c.source = s.source
                WHERE s.source = ANY(%s) ORDER BY s.source""",
            (list(STORES),),
        ).fetchall()
    for source, enabled, until, reason, indexed, addresses, read in rows:
        print(
            f"{source}: enabled={enabled} addresses={addresses} read_ok={read} "
            f"indexed_at={indexed} paused_until={until} reason={reason}"
        )
    return 0


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    parser = argparse.ArgumentParser(prog="collect.stores")
    parser.add_argument("command", choices=("index", "run", "status"))
    parser.add_argument("--batch", type=int, default=100, help="product pages per store")
    args = parser.parse_args(argv)
    if args.command == "status":
        return status()
    return run(enabled_stores(), args.batch, index_only=args.command == "index")


if __name__ == "__main__":
    sys.exit(main())
