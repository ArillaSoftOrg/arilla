"""`price_drop` rebuild against a real database (decision 0379). Synthetic rows only."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import psycopg
import pytest

from db.connection import connect, database_url
from deals.pipeline import collected_rows, feed_rows, run

pytestmark = pytest.mark.integration

SLUGS = ("deals-test-collected", "deals-test-feed")


def _owner() -> psycopg.Connection:
    return psycopg.connect(database_url("DATABASE_URL_OWNER"), autocommit=True)


def _cleanup(cur: psycopg.Cursor) -> None:
    offers = (
        "SELECT o.id FROM offer o JOIN merchant m ON m.id = o.merchant_id WHERE m.slug = ANY(%s)"
    )
    cur.execute(f"DELETE FROM price_point WHERE offer_id IN ({offers})", (list(SLUGS),))
    cur.execute("DELETE FROM offer WHERE id IN (" + offers + ")", (list(SLUGS),))
    cur.execute("DELETE FROM product WHERE slug LIKE 'deals-test-%%'")
    cur.execute("DELETE FROM merchant WHERE slug = ANY(%s)", (list(SLUGS),))
    cur.execute("DELETE FROM category WHERE slug = 'deals-test-cat'")


def _offer(cur: psycopg.Cursor, slug: str, source_type: str, price: int) -> int:
    cur.execute(
        "INSERT INTO merchant (slug, name, domain, source_type, is_active)"
        " VALUES (%s, %s, %s, %s, TRUE) RETURNING id",
        (slug, slug, f"{slug}.invalid", source_type),
    )
    merchant_id = cur.fetchone()[0]
    cur.execute(
        "INSERT INTO product (slug, title, category_id, publication_state)"
        " SELECT %s, 'Test urunu', id, 'published' FROM category WHERE slug = 'deals-test-cat'"
        " RETURNING id",
        (slug,),
    )
    product_id = cur.fetchone()[0]
    cur.execute(
        "INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price)"
        " VALUES (%s, %s, 'X1', 'https://example.invalid/x', 'Test urunu', %s) RETURNING id",
        (merchant_id, product_id, price),
    )
    return cur.fetchone()[0]


@pytest.fixture
def owner() -> Iterator[psycopg.Connection]:
    conn = _owner()
    with conn.cursor() as cur:
        _cleanup(cur)
        cur.execute(
            "INSERT INTO category (slug, name, path)"
            " VALUES ('deals-test-cat', 'Test', 'elektronik/deals-test')"
        )
    try:
        yield conn
    finally:
        with conn.cursor() as cur:
            _cleanup(cur)
        conn.close()


def test_feed_drop_is_written_once(owner: psycopg.Connection) -> None:
    now = datetime.now(UTC)
    with owner.cursor() as cur:
        offer_id = _offer(cur, SLUGS[1], "api", 8_000)
        for days_ago, price in ((5, 10_000), (1, 8_000)):
            cur.execute(
                "INSERT INTO price_point (offer_id, observed_at, price, in_stock)"
                " VALUES (%s, %s, %s, TRUE)",
                (offer_id, now - timedelta(days=days_ago), price),
            )
        cur.execute("UPDATE offer SET last_seen_at = %s WHERE id = %s", (now, offer_id))
    with connect() as conn:
        for _ in range(2):
            assert run(conn, collected=False, now=now).written >= 1
        stored = conn.execute(
            "SELECT category_key, drop_bp, method, savings FROM price_drop WHERE offer_id = %s",
            (offer_id,),
        ).fetchall()
    assert stored == [("elektronik", 2000, "previous", 2_000)]


def test_stale_or_changed_offer_is_left_out(owner: psycopg.Connection) -> None:
    now = datetime.now(UTC)
    with owner.cursor() as cur:
        offer_id = _offer(cur, SLUGS[1], "api", 8_000)
        for days_ago, price in ((9, 10_000), (5, 8_000)):
            cur.execute(
                "INSERT INTO price_point (offer_id, observed_at, price, in_stock)"
                " VALUES (%s, %s, %s, TRUE)",
                (offer_id, now - timedelta(days=days_ago), price),
            )
        cur.execute(
            "UPDATE offer SET last_seen_at = %s WHERE id = %s", (now - timedelta(days=5), offer_id)
        )
    with connect() as conn:
        assert offer_id not in {row["offer_id"] for row in feed_rows(conn, now)}
        assert offer_id not in {row["offer_id"] for row in collected_rows(conn, now)}
