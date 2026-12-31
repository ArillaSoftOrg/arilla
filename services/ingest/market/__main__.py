"""Imports a collector file into the market tables (decision 0385).

python -m market PATH.jsonl

Idempotent: a stored history day is never overwritten and the same observation is inserted once.
Refuses a database that is not on this machine; production import is a separate decision.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from urllib.parse import urlsplit

from psycopg.types.json import Jsonb

from db.connection import connect, database_url

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}
SPIKE_RATIO = 1.5

PRODUCT = """
INSERT INTO market_product (source, external_id, url, name, brand, category, gtin,
                            image_urls, attributes, observed_at)
VALUES (%(source)s, %(externalId)s, %(url)s, %(name)s, %(brand)s, %(category)s, %(gtin)s,
        %(images)s, %(attributes)s, %(observedAt)s)
ON CONFLICT (source, external_id) DO UPDATE SET
    url = EXCLUDED.url, name = EXCLUDED.name, brand = EXCLUDED.brand,
    category = EXCLUDED.category, gtin = EXCLUDED.gtin, image_urls = EXCLUDED.image_urls,
    attributes = EXCLUDED.attributes, observed_at = EXCLUDED.observed_at
WHERE market_product.observed_at <= EXCLUDED.observed_at
"""
OFFER = """
INSERT INTO market_offer (market_product_id, url, merchant_name, seller_name, price,
                          in_stock, item_condition, observed_at)
VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
ON CONFLICT DO NOTHING
"""
DAY = """
INSERT INTO market_price_day (market_product_id, day, price) VALUES (%s, %s, %s)
ON CONFLICT DO NOTHING
"""


def spikes(history: list[list]) -> int:
    """Day-over-day jumps of SPIKE_RATIO or more, in either direction."""
    prices = [price for _, price in history]
    return sum(
        max(a, b) >= SPIKE_RATIO * min(a, b) for a, b in zip(prices, prices[1:], strict=False)
    )


def import_records(conn, records: list[dict]) -> None:
    with conn.cursor() as cur:
        for record in records:
            values = {
                **record,
                "images": Jsonb(record["images"]),
                "attributes": Jsonb(record["attributes"]),
            }
            cur.execute(PRODUCT, values)
            cur.execute(
                "SELECT id FROM market_product WHERE source = %s AND external_id = %s",
                (record["source"], record["externalId"]),
            )
            product_id = cur.fetchone()[0]
            cur.executemany(
                OFFER,
                [
                    (product_id, o["url"], o["merchant"], o["seller"], o["price"],
                     o["inStock"], o["condition"], record["observedAt"])
                    for o in record["offers"]
                ],
            )
            cur.executemany(DAY, [(product_id, day, price) for day, price in record["history"]])


def main() -> None:
    parser = argparse.ArgumentParser(prog="market")
    parser.add_argument("file", type=Path)
    args = parser.parse_args()
    if urlsplit(database_url()).hostname not in LOCAL_HOSTS:
        raise SystemExit("DATABASE_URL yerel degil; aktarim yapilmadi.")

    text = args.file.read_text(encoding="utf-8")
    records = [json.loads(line) for line in text.splitlines() if line.strip()]
    with connect() as conn:
        import_records(conn, records)
        conn.commit()

    total = len(records) or 1
    print(f"urun {len(records)}")
    print(f"  gecmisi olan   {sum(bool(r['history']) for r in records)}")
    print(f"  30+ gun        {sum(len(r['history']) >= 30 for r in records)}")
    print(f"  teklif/urun    {sum(len(r['offers']) for r in records) / total:.1f}")
    print(f"  sicramali urun {sum(spikes(r['history']) > 0 for r in records)}")


if __name__ == "__main__":
    main()
