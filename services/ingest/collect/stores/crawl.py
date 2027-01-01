"""Read due product pages of one store and hand them to the existing catalog intake.

A batch is one `collection_run`: the database quota triggers apply, every request is reserved
before it is sent, and `feeds auto-import` picks the closed run up like any other collection.
"""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import httpx
import psycopg

from collect.link.extract import extract
from collect.link.price import parse_structured_price
from collect.records import RecordRejected
from collect.stores.config import Store
from collect.stores.net import BLOCK_STATUSES, HostNotAllowed, Refused, StoreClient
from collect.stores.text import address_text, words

logger = logging.getLogger(__name__)

PAUSE_AFTER_BLOCK = timedelta(hours=24)
MAX_CONSECUTIVE_ERRORS = 5
#: Days until the next read, by what happened.
REFRESH_DEMANDED = timedelta(days=1)
#: A collected product is read once a day (decision 0409).
REFRESH_DEFAULT = timedelta(days=1)
RETRY_GONE = timedelta(days=30)
RETRY_UNREADABLE = timedelta(days=14)
_GTIN = re.compile(r"^(?:[0-9]{8}|[0-9]{12,14})$")


@dataclass
class BatchResult:
    source: str
    requested: int = 0
    collected: int = 0
    failed: int = 0
    run_id: int | None = None
    #: Why nothing (more) was done; None when the batch ran to its end.
    stopped: str | None = None


@dataclass(frozen=True)
class Target:
    external_id: str
    url: str
    demanded: bool
    last_title: str | None
    last_price_minor: int | None


@dataclass(frozen=True)
class Record:
    title: str
    price_minor: int
    in_stock: bool | None
    image_url: str | None
    brand: str | None
    category: str | None
    gtin: str | None
    list_price_minor: int | None = None


def _kurus(shown: str) -> int:
    """ "5.565" or "696,50" as printed on a Turkish page."""
    whole, _, fraction = shown.replace(".", "").partition(",")
    return int(whole) * 100 + int(fraction or 0)


def parse_product(body: str, store: Store | None = None) -> Record | None:
    """Only the page's structured product data counts; a price guessed from text does not."""
    found = extract(body)
    if found is None or found.source_layer == "heuristic" or not found.usable:
        return None
    if (found.currency or "").upper() not in ("TRY", "TL"):
        return None
    try:
        price = parse_structured_price(found.price_text)
    except RecordRejected:
        return None
    title = " ".join((found.title or "").split())[:500]
    if price <= 0 or not title:
        return None
    list_price = None
    if store is not None and store.discount is not None and store.discount_marker in body:
        match = store.discount.search(body)
        # The struck price must be the one the structured data names, or we do not know.
        if match is None or _kurus(match.group(1)) != price:
            return None
        asked = _kurus(match.group(2))
        if not 0 < asked <= price:
            return None
        if asked < price:
            list_price, price = price, asked
    image = found.image_url or ""
    if image.startswith("//"):
        image = "https:" + image
    gtin = (found.gtin or "").strip()
    return Record(
        title=title,
        price_minor=price,
        in_stock=found.in_stock,
        image_url=image if image.startswith("https://") and len(image) <= 2048 else None,
        brand=(found.brand or "").strip()[:200] or None,
        category=(found.category or "").strip()[:500] or None,
        gtin=gtin if _GTIN.match(gtin) else None,
        list_price_minor=list_price,
    )


#: Share of every batch kept for addresses never read, so refreshing does not end discovery.
NEW_SHARE = 5

_COLUMNS = """
SELECT external_id, url, demanded_at IS NOT NULL, last_title, last_price_minor
  FROM crawl_url
 WHERE source = %s"""

#: Products already collected. The age test also covers rows scheduled before decision 0409.
DUE_KNOWN = (
    _COLUMNS
    + """ AND last_price_minor IS NOT NULL
   AND (next_fetch_at <= now()
        OR (last_outcome = 'ok' AND last_fetched_at <= now() - interval '1 day'))
 ORDER BY demanded_at NULLS LAST, last_fetched_at, external_id
 LIMIT %s
"""
)

DUE_NEW = (
    _COLUMNS
    + """ AND last_price_minor IS NULL AND next_fetch_at <= now()
 ORDER BY demanded_at NULLS LAST, last_fetched_at NULLS FIRST, next_fetch_at, external_id
 LIMIT %s
"""
)

INTAKE = """
INSERT INTO catalog_intake_record
    (run_id, external_id, title, url, price_minor, currency, in_stock, image_url, brand,
     category_raw, gtin, found_via, list_price_minor, source_page, source_observed_at)
VALUES (%s, %s, %s, %s, %s, 'TRY', %s, %s, %s, %s, %s, %s, %s, 'product_page', now())
ON CONFLICT (run_id, external_id) DO NOTHING
"""


def paused(conn: psycopg.Connection, source: str) -> str | None:
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "SELECT pause_reason FROM crawl_store WHERE source = %s AND paused_until > now()",
            (source,),
        )
        row = cur.fetchone()
    return None if row is None else str(row[0])


def pause(conn: psycopg.Connection, source: str, reason: str) -> None:
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """INSERT INTO crawl_store (source, paused_until, pause_reason)
               VALUES (%(s)s, %(until)s, %(reason)s)
               ON CONFLICT (source) DO UPDATE
                  SET paused_until = %(until)s, pause_reason = %(reason)s, updated_at = now()""",
            {"s": source, "until": datetime.now(UTC) + PAUSE_AFTER_BLOCK, "reason": reason},
        )
    logger.warning("%s: paused (%s)", source, reason)


def remaining_today(conn: psycopg.Connection, source: str) -> int | None:
    """Requests left in today's budget; None when the source has no enabled policy."""
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """SELECT s.daily_max_requests - COALESCE(u.requests, 0), s.daily_max_requests
                 FROM collection_source s
                 LEFT JOIN collection_usage_day u
                   ON u.source = s.source AND u.usage_date = (now() AT TIME ZONE 'UTC')::date
                WHERE s.source = %s AND s.enabled""",
            (source,),
        )
        row = cur.fetchone()
    if row is None:
        return None
    return 1_000_000 if row[1] is None else max(int(row[0]), 0)


def close_stale_runs(conn: psycopg.Connection, source: str) -> None:
    """A crashed batch leaves its run open. Completed, so that what it read is still imported.

    Only called while holding the store's lock: no live batch of ours owns such a run.
    """
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """UPDATE collection_run SET status = 'completed', closed_at = now()
                WHERE source = %s AND status = 'open' AND options ->> 'origin' = 'server'""",
            (source,),
        )


def ran_recently(conn: psycopg.Connection, source: str, hours: int) -> bool:
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """SELECT 1 FROM collection_run
                WHERE source = %s AND options ->> 'origin' = 'server'
                  AND reserved_at > now() - make_interval(hours => %s)""",
            (source, hours),
        )
        return cur.fetchone() is not None


def open_run(conn: psycopg.Connection, source: str) -> tuple[int, int] | str:
    """(run id, request budget), or why the quota refused."""
    try:
        with conn.transaction(), conn.cursor() as cur:
            cur.execute(
                """INSERT INTO collection_run (source, expires_at, max_requests, options)
                   VALUES (%s, now(), 1, '{"origin": "server"}'::jsonb)
                   RETURNING id, max_requests""",
                (source,),
            )
            row = cur.fetchone()
    except psycopg.errors.UniqueViolation:
        return "run_already_open"
    except psycopg.errors.RaiseException as error:
        return str(error.diag.message_primary)
    assert row is not None
    return int(row[0]), int(row[1])


def _finish(
    conn: psycopg.Connection,
    source: str,
    target: Target,
    outcome: str,
    again_in: timedelta,
    record: Record | None = None,
) -> None:
    ok = record is not None
    with conn.cursor() as cur:
        cur.execute(
            """UPDATE crawl_url
                  SET last_fetched_at = now(), last_outcome = %(outcome)s,
                      next_fetch_at = now() + %(again)s,
                      fail_count = CASE WHEN %(ok)s THEN 0
                                        ELSE LEAST(fail_count + 1, 100) END,
                      demanded_at = NULL,
                      last_title = COALESCE(%(title)s, last_title),
                      last_price_minor = COALESCE(%(price)s, last_price_minor),
                      search_text = COALESCE(%(search)s, search_text)
                WHERE source = %(source)s AND external_id = %(id)s""",
            {
                "outcome": outcome,
                "again": again_in,
                "ok": ok,
                "title": record.title if record else None,
                "price": record.price_minor if record else None,
                "search": " ".join(
                    dict.fromkeys(
                        words(f"{record.brand or ''} {record.title} {address_text(target.url)}")
                    )
                )
                if record
                else None,
                "source": source,
                "id": target.external_id,
            },
        )


def _write(conn: psycopg.Connection, run_id: int, target: Target, record: Record) -> None:
    with conn.cursor() as cur:
        cur.execute(
            INTAKE,
            (
                run_id,
                target.external_id,
                record.title,
                target.url,
                record.price_minor,
                record.in_stock,
                record.image_url,
                record.brand,
                record.category,
                record.gtin,
                "server_demand" if target.demanded else "server_crawl",
                record.list_price_minor,
            ),
        )


def due_targets(conn: psycopg.Connection, source: str, limit: int) -> list[Target]:
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(DUE_KNOWN, (source, limit))
        known = [Target(*row) for row in cur.fetchall()]
        cur.execute(DUE_NEW, (source, limit))
        new = [Target(*row) for row in cur.fetchall()]
    take_new = min(len(new), max(limit // NEW_SHARE, limit - len(known)))
    # Demanded addresses go first: the run budget may cut the end of the list.
    return sorted(known[: limit - take_new] + new[:take_new], key=lambda t: not t.demanded)


def crawl_store(conn: psycopg.Connection, client: StoreClient, batch: int) -> BatchResult:
    source = client.store.slug
    result = BatchResult(source)
    reason = paused(conn, source)
    if reason:
        result.stopped = f"paused:{reason}"
        return result
    close_stale_runs(conn, source)
    remaining = remaining_today(conn, source)
    if remaining is None:
        result.stopped = "source_disabled"
        return result
    limit = min(batch, remaining)
    if limit <= 0:
        result.stopped = "daily_budget"
        return result
    targets = due_targets(conn, source, limit)
    if not targets:
        result.stopped = "nothing_due"
        return result
    try:
        client.robots()
    except (Refused, HostNotAllowed, httpx.HTTPError) as error:
        pause(conn, source, str(error)[:200] or type(error).__name__)
        result.stopped = "robots"
        return result

    hours = client.store.hours_between_runs
    if hours and ran_recently(conn, source, hours):
        result.stopped = "run_spacing"
        return result
    opened = open_run(conn, source)
    if isinstance(opened, str):
        result.stopped = opened
        return result
    result.run_id, budget = opened
    try:
        _read(conn, client, targets[:budget], result)
    finally:
        summary = {"collected": result.collected, "failed": result.failed}
        with conn.transaction(), conn.cursor() as cur:
            cur.execute(
                """UPDATE collection_run
                      SET status = 'completed', closed_at = now(), summary = %s::jsonb
                    WHERE id = %s AND status = 'open'""",
                (json.dumps(summary), result.run_id),
            )
    return result


def _read(
    conn: psycopg.Connection, client: StoreClient, targets: list[Target], result: BatchResult
) -> None:
    source = client.store.slug
    errors = 0
    for target in targets:
        with conn.transaction(), conn.cursor() as cur:
            cur.execute(
                "UPDATE collection_run SET requests_made = requests_made + 1 WHERE id = %s",
                (result.run_id,),
            )
        result.requested += 1
        try:
            response = client.get(target.url)
        except (Refused, HostNotAllowed):
            with conn.transaction():
                _finish(conn, source, target, "refused", RETRY_GONE)
            result.failed += 1
            continue
        except httpx.HTTPError as error:
            with conn.transaction():
                _finish(conn, source, target, type(error).__name__, timedelta(hours=6))
            result.failed += 1
            errors += 1
        else:
            status = response.status_code
            if status in BLOCK_STATUSES:
                pause(conn, source, f"http_{status}")
                result.stopped = f"http_{status}"
                return
            record = parse_product(response.text, client.store) if status == 200 else None
            if record is not None:
                errors = 0
                again = REFRESH_DEMANDED if target.demanded else REFRESH_DEFAULT
                with conn.transaction():
                    _write(conn, result.run_id, target, record)
                    _finish(conn, source, target, "ok", again, record)
                result.collected += 1
                continue
            result.failed += 1
            gone = status in (404, 410)
            errors = errors + 1 if status >= 500 else 0
            with conn.transaction():
                # A page that was on sale and is gone is reported once as out of stock.
                if gone and target.last_title and target.last_price_minor:
                    _write(
                        conn,
                        result.run_id,
                        target,
                        Record(
                            target.last_title,
                            target.last_price_minor,
                            False,
                            None,
                            None,
                            None,
                            None,
                        ),
                    )
                outcome = "unreadable" if status == 200 else f"http_{status}"
                _finish(conn, source, target, outcome, RETRY_GONE if gone else RETRY_UNREADABLE)
        if errors >= MAX_CONSECUTIVE_ERRORS:
            pause(conn, source, "repeated_errors")
            result.stopped = "repeated_errors"
            return
