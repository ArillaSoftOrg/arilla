"""Reads the store pages of the market products once a day (decision 0406).

python -m market.watch

Only stores in `STORES`: robots.txt is obeyed, the client names itself, and a 401/403/429/503
stops that store for the run. Writes `price_point`, the offer's current price and the
`price_drop` rows with method `market`.
"""

from __future__ import annotations

import json
import logging
import re
import statistics
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

import httpx
import psycopg

from collect.stores.config import Store
from collect.stores.crawl import parse_product
from collect.stores.net import BLOCK_STATUSES, HostNotAllowed, Refused, StoreClient
from db import job_run
from db.connection import database_url
from deals.categories import section_of

logger = logging.getLogger(__name__)

#: Store domains whose terms showed no ban on automated reading (screened 1 January 2027).
STORES = frozenset(
    {
        "adanamedikal.com",
        "aletler.com.tr",
        "armadasaat.com",
        "bebekbeziburada.com",
        "beymen.com",
        "bezevim.com",
        "daffne.com",
        "derkoz.com",
        "dermoderm.com",
        "dermoevim.com",
        "devaeczanesi.com",
        "dr.com.tr",
        "evdekieczanem.com",
        "evidea.com",
        "gratis.com",
        "gurbuzsaat.com",
        "hirdavatbulurum.com",
        "idefix.com",
        "kozvit.com",
        "lowell.com.tr",
        "narecza.com",
        "niller.com",
        "orfoteknik.com",
        "oturdugunyerdenal.com",
        "pamour.com.tr",
        "recete.com",
        "rossmann.com.tr",
        "softexen.com",
        "sportime.com.tr",
        "sportive.com.tr",
        "tshop.com.tr",
        "turkcell.com.tr",
        "turuncueczane.com",
        "vitaminbox.com.tr",
    }
)
META_PRICE = re.compile(
    r"""(?:product:price:amount|itemprop=["']price["'])[^>]{0,40}content=["'](\d+(?:\.\d{1,2})?)"""
)
#: A price this far from the last one is more likely a wrong page than a real change.
MIN_RATIO, MAX_RATIO = 0.6, 1.6
ISTANBUL = ZoneInfo("Europe/Istanbul")

OFFERS = """
SELECT o.id, o.url, o.product_id, o.current_price, m.domain
  FROM offer o
  JOIN merchant m ON m.id = o.merchant_id
  JOIN product p ON p.id = o.product_id AND p.publication_state = 'published'
 WHERE o.is_active
   AND EXISTS (SELECT 1 FROM market_product mp WHERE mp.product_id = o.product_id)
 ORDER BY m.domain, o.id
"""

SERIES = """
WITH market AS (
    SELECT d.day, min(d.price) AS price
      FROM market_product mp JOIN market_price_day d ON d.market_product_id = mp.id
     WHERE mp.product_id = %(id)s AND d.day >= current_date - 90
     GROUP BY d.day
), own AS (
    SELECT (pp.observed_at AT TIME ZONE 'Europe/Istanbul')::date AS day, min(pp.price) AS price
      FROM offer o JOIN price_point pp ON pp.offer_id = o.id
     WHERE o.product_id = %(id)s AND pp.in_stock
       AND pp.observed_at > (SELECT max(day) + 1 FROM market)
     GROUP BY 1
)
SELECT day, price FROM market UNION ALL SELECT day, price FROM own ORDER BY day
"""

BEST_OFFER = """
SELECT o.id, o.current_price, o.merchant_id, p.brand_id, p.title,
       (SELECT mp.category FROM market_product mp WHERE mp.product_id = p.id LIMIT 1),
       (SELECT d.category_key FROM price_drop d
         WHERE d.product_id = p.id AND d.method = 'market' LIMIT 1)
  FROM offer o JOIN product p ON p.id = o.product_id
 WHERE o.product_id = %(id)s AND o.is_active AND o.in_stock AND o.currency = 'TRY'
   AND o.current_price > 0 AND o.last_seen_at > now() - interval '26 hours'
 ORDER BY o.current_price, o.id
 LIMIT 1
"""


@dataclass(frozen=True)
class Reading:
    price: int
    in_stock: bool


def read_price(body: str) -> Reading | None:
    record = parse_product(body)
    if record is not None:
        return Reading(record.price_minor, record.in_stock is not False)
    meta = META_PRICE.search(body)
    if meta is None:
        return None
    return Reading(round(float(meta.group(1)) * 100), True)


def plausible(price: int, previous: int | None) -> bool:
    return price > 0 and (not previous or MIN_RATIO <= price / previous <= MAX_RATIO)


def drop_of(series: list[tuple[date, int]], price: int, today: date) -> dict | None:
    """The drop of `price` against the 30 days before it started, or None."""
    earlier = [(day, value) for day, value in series if day < today]
    if not earlier:
        return None
    start = len(earlier)
    while start > 0 and earlier[start - 1][1] <= price * 1.02:
        start -= 1
    window = [value for _, value in earlier[max(0, start - 30) : start]]
    if not window:
        return None
    reference = round(statistics.median(window))
    drop_bp = round((1 - price / reference) * 10000)
    if not 1500 <= drop_bp <= 8500:
        return None
    dropped = earlier[start][0] if start < len(earlier) else today
    spark = [[str(day), value] for day, value in earlier[max(0, start - 30) :]]
    return {
        "reference": reference,
        "drop_bp": drop_bp,
        "dropped_at": datetime(dropped.year, dropped.month, dropped.day, 12, tzinfo=UTC),
        "spark": json.dumps([*spark, [str(today), price]]),
    }


def read_offers(conn: psycopg.Connection) -> tuple[set[int], dict[str, int]]:
    by_host: dict[str, list[tuple]] = defaultdict(list)
    for row in conn.execute(OFFERS).fetchall():
        if row[4] in STORES:
            by_host[urlsplit(row[1]).netloc].append(row)
    seen: set[int] = set()
    counts = {"requested": 0, "written": 0, "failed": 0}
    for host, offers in by_host.items():
        with StoreClient(Store(offers[0][4], host, "", re.compile("$^"))) as client:
            for offer_id, url, product_id, previous, _ in offers:
                counts["requested"] += 1
                try:
                    response = client.get(url)
                except (Refused, HostNotAllowed, httpx.HTTPError) as error:
                    logger.warning("%s: offer %s %s", host, offer_id, type(error).__name__)
                    counts["failed"] += 1
                    continue
                if response.status_code in BLOCK_STATUSES:
                    logger.warning("%s: http_%s, store skipped", host, response.status_code)
                    counts["failed"] += 1
                    break
                if response.status_code in (404, 410) and previous:
                    reading = Reading(previous, False)
                else:
                    reading = read_price(response.text) if response.status_code == 200 else None
                if reading is None or not plausible(reading.price, previous):
                    logger.warning("%s: offer %s no trusted price", host, offer_id)
                    counts["failed"] += 1
                    continue
                with conn.transaction():
                    conn.execute(
                        "INSERT INTO price_point (offer_id, price, in_stock) VALUES (%s, %s, %s)",
                        (offer_id, reading.price, reading.in_stock),
                    )
                    conn.execute(
                        """UPDATE offer SET current_price = %s, in_stock = %s,
                                  last_seen_at = now() WHERE id = %s""",
                        (reading.price, reading.in_stock, offer_id),
                    )
                seen.add(product_id)
                counts["written"] += 1
    return seen, counts


def rebuild_drops(conn: psycopg.Connection, product_ids: set[int], now: datetime) -> int:
    """Only products read in this run; the others keep their row until it ages out."""
    today = now.astimezone(ISTANBUL).date()
    written = 0
    for product_id in sorted(product_ids):
        with conn.transaction():
            conn.execute("SELECT refresh_product_aggregates(ARRAY[%s]::bigint[])", (product_id,))
            offer = conn.execute(BEST_OFFER, {"id": product_id}).fetchone()
            conn.execute(
                "DELETE FROM price_drop WHERE product_id = %s AND method = 'market'", (product_id,)
            )
            if offer is None:
                continue
            offer_id, price, merchant_id, brand_id, title, category, section = offer
            series = conn.execute(SERIES, {"id": product_id}).fetchall()
            drop = drop_of(series, price, today)
            section = section or section_of(category, title)
            if drop is None or section is None:
                continue
            written += conn.execute(
                """INSERT INTO price_drop (offer_id, product_id, merchant_id, brand_id,
                       category_key, currency, current_price, reference_price, savings, drop_bp,
                       method, dropped_at, verified_at, spark, computed_at)
                   VALUES (%s, %s, %s, %s, %s, 'TRY', %s, %s, %s, %s, 'market', %s, %s,
                       %s::jsonb, %s)
                   ON CONFLICT DO NOTHING""",
                (
                    offer_id,
                    product_id,
                    merchant_id,
                    brand_id,
                    section,
                    price,
                    drop["reference"],
                    drop["reference"] - price,
                    drop["drop_bp"],
                    drop["dropped_at"],
                    now,
                    drop["spark"],
                    now,
                ),
            ).rowcount
    return written


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    with job_run.track("market_watch") as record:
        with psycopg.connect(
            database_url("DATABASE_URL"),
            autocommit=True,
            application_name="arilla-ingest:market_watch",
        ) as conn:
            seen, counts = read_offers(conn)
            counts["drops"] = rebuild_drops(conn, seen, datetime.now(UTC))
        record.detail = counts
        record.status = "success" if counts["written"] else "partial"
    logger.info("market watch: %s", counts)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
