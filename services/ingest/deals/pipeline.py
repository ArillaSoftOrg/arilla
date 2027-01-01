"""Reads verified observations, rebuilds `price_drop` for one scope.

Two sources of observations:
- collected stores (`merchant.source_type = 'user_discovered'`): `catalog_intake_record`, which
  keeps the real time of every record (`price_point` gets one time per merged run);
- feed stores: `price_point` (written when price or stock changes) plus the feed's last sighting.

The table is derived data: a run deletes its scope's rows and inserts the new set in one
transaction, so running twice gives the same result.
"""

from __future__ import annotations

import json
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

import psycopg

from deals.categories import section_of
from deals.drops import Drop, Observation, find_drop

HISTORY_DAYS = 45
#: Price must have been verified this recently.
MAX_AGE_COLLECTED = timedelta(hours=24)
MAX_AGE_FEED = timedelta(hours=48)
#: Offer id span read from `price_point` per batch.
BATCH_SPAN = 50_000

INTAKE = """
SELECT r.source, i.external_id, i.source_observed_at, i.price_minor, i.in_stock,
       i.variant_external_id, i.seller_external_id
  FROM catalog_intake_record i
  JOIN collection_run r ON r.id = i.run_id
 WHERE i.currency = 'TRY' AND i.price_minor > 0
   AND i.source_observed_at >= %(since)s
"""

# `LIMIT 1` in LATERAL keeps the planner on the unique index instead of hashing all offers.
COLLECTED_OFFERS = """
SELECT k.source, k.external_id, o.id, o.product_id, o.merchant_id, p.brand_id, o.currency,
       o.current_price, o.in_stock, NULL::timestamptz, p.title, c.path
  FROM unnest(%(sources)s::text[], %(external_ids)s::text[]) AS k(source, external_id)
  JOIN merchant m ON m.slug = k.source AND m.is_active AND m.source_type = 'user_discovered'
 CROSS JOIN LATERAL (
       SELECT * FROM offer o WHERE o.merchant_id = m.id AND o.external_id = k.external_id LIMIT 1
       ) o
  JOIN product p ON p.id = o.product_id AND p.publication_state = 'published'
  LEFT JOIN category c ON c.id = p.category_id
 WHERE o.is_active
"""

# Cheap prefilter: a drop needs a last price at least 15% under an earlier one.
FEED_HISTORY = """
SELECT offer_id,
       array_agg(observed_at ORDER BY observed_at),
       array_agg(price ORDER BY observed_at),
       array_agg(in_stock ORDER BY observed_at)
  FROM price_point
 WHERE offer_id >= %(low)s AND offer_id < %(high)s AND observed_at >= %(since)s
 GROUP BY offer_id
HAVING count(*) >= 2 AND (array_agg(price ORDER BY observed_at DESC))[1] * 100 <= max(price) * 85
"""

FEED_OFFERS = """
SELECT NULL::text, NULL::text, o.id, o.product_id, o.merchant_id, p.brand_id, o.currency,
       o.current_price, o.in_stock, coalesce(f.last_seen_at, o.last_seen_at), p.title, c.path
  FROM unnest(%(offer_ids)s::bigint[]) AS k(id)
 CROSS JOIN LATERAL (SELECT * FROM offer o WHERE o.id = k.id LIMIT 1) o
  JOIN merchant m ON m.id = o.merchant_id AND m.is_active AND m.source_type <> 'user_discovered'
  JOIN product p ON p.id = o.product_id AND p.publication_state = 'published'
  LEFT JOIN category c ON c.id = p.category_id
  LEFT JOIN feed_source_offer f ON f.feed_source_id = o.feed_source_id AND f.offer_id = o.id
 WHERE o.is_active
"""

DELETE_SCOPE = """
DELETE FROM price_drop d USING merchant m
 WHERE m.id = d.merchant_id AND (m.source_type = 'user_discovered') = %(collected)s
   AND d.method <> 'market'
"""

INSERT = """
INSERT INTO price_drop (
    offer_id, product_id, merchant_id, brand_id, category_key, currency, current_price,
    reference_price, savings, drop_bp, method, dropped_at, verified_at, spark, computed_at
) VALUES (
    %(offer_id)s, %(product_id)s, %(merchant_id)s, %(brand_id)s, %(category_key)s, %(currency)s,
    %(current_price)s, %(reference_price)s, %(savings)s, %(drop_bp)s, %(method)s,
    %(dropped_at)s, %(verified_at)s, %(spark)s::jsonb, %(computed_at)s
) ON CONFLICT DO NOTHING
"""

Row = dict[str, Any]
Key = tuple[int, str]


@dataclass
class Report:
    rows: list[Row]
    written: int = 0


def _row(offer: tuple[Any, ...], drop: Drop, section: str, now: datetime) -> Row:
    return {
        "offer_id": offer[2],
        "product_id": offer[3],
        "merchant_id": offer[4],
        "brand_id": offer[5],
        "category_key": section,
        "currency": offer[6],
        "current_price": drop.current_price,
        "reference_price": drop.reference_price,
        "savings": drop.savings,
        "drop_bp": drop.drop_bp,
        "method": drop.method,
        "dropped_at": drop.dropped_at,
        "verified_at": drop.verified_at,
        "spark": json.dumps(drop.spark),
        "computed_at": now,
    }


def _accept(offer: tuple[Any, ...], drop: Drop, now: datetime, max_age: timedelta) -> Row | None:
    """Live offer must still show the dropped price, and the sighting must be fresh."""
    current_price, in_stock = offer[7], offer[8]
    if not in_stock or current_price != drop.current_price or now - drop.verified_at > max_age:
        return None
    section = section_of(offer[11], offer[10])
    return None if section is None else _row(offer, drop, section, now)


def _best(rows: Iterable[Row]) -> list[Row]:
    """One card per product and currency: the largest drop, then the lowest price."""
    chosen: dict[Key, Row] = {}
    for row in sorted(rows, key=lambda r: (-r["drop_bp"], r["current_price"], r["offer_id"])):
        chosen.setdefault((row["product_id"], row["currency"]), row)
    return list(chosen.values())


def collected_rows(conn: psycopg.Connection, now: datetime) -> list[Row]:
    series: dict[tuple[str, str], list[Observation]] = {}
    with conn.cursor() as cur:
        cur.execute(INTAKE, {"since": now - timedelta(days=HISTORY_DAYS)})
        for source, external_id, at, price, in_stock, variant, seller in cur:
            series.setdefault((source, external_id), []).append(
                Observation(at, price, in_stock, variant, seller)
            )
        drops = {key: drop for key, items in series.items() if (drop := find_drop(items, now))}
        if not drops:
            return []
        cur.execute(
            COLLECTED_OFFERS,
            {"sources": [k[0] for k in drops], "external_ids": [k[1] for k in drops]},
        )
        rows = [
            row
            for offer in cur.fetchall()
            if (row := _accept(offer, drops[(offer[0], offer[1])], now, MAX_AGE_COLLECTED))
        ]
    return _best(rows)


def _feed_batch(cur: psycopg.Cursor, low: int, high: int, now: datetime) -> list[Row]:
    cur.execute(
        FEED_HISTORY, {"low": low, "high": high, "since": now - timedelta(days=HISTORY_DAYS)}
    )
    history = {offer_id: (ats, prices, stocks) for offer_id, ats, prices, stocks in cur.fetchall()}
    if not history:
        return []
    cur.execute(FEED_OFFERS, {"offer_ids": list(history)})
    rows: list[Row] = []
    for offer in cur.fetchall():
        series = zip(*history[offer[2]], strict=True)
        items = [Observation(at, price, stock) for at, price, stock in series]
        seen_at, current_price, in_stock = offer[9], offer[7], offer[8]
        # The feed saw the offer after the last change: that is a verified observation too.
        if seen_at > items[-1].at and current_price == items[-1].price:
            items.append(Observation(seen_at, current_price, in_stock))
        drop = find_drop(items, now)
        if drop and (row := _accept(offer, drop, now, MAX_AGE_FEED)):
            rows.append(row)
    return rows


def feed_rows(conn: psycopg.Connection, now: datetime, *, span: int = BATCH_SPAN) -> list[Row]:
    rows: list[Row] = []
    with conn.cursor() as cur:
        cur.execute("SELECT min(id), max(id) FROM offer")
        first, last = cur.fetchone() or (None, None)
        if first is None:
            return []
        for low in range(first, last + 1, span):
            rows.extend(_feed_batch(cur, low, low + span, now))
            # Read-only so far: end the transaction so a long scan does not hold back vacuum.
            conn.rollback()
    return _best(rows)


def run(
    conn: psycopg.Connection, *, collected: bool, now: datetime, dry_run: bool = False
) -> Report:
    rows = collected_rows(conn, now) if collected else feed_rows(conn, now)
    conn.rollback()
    report = Report(rows)
    if dry_run:
        return report
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(DELETE_SCOPE, {"collected": collected})
        if rows:
            cur.executemany(INSERT, rows)
            report.written = cur.rowcount
    return report
