"""Karar 0410 paritesi: fiyat isi, TypeScript ile ayni durum tablosunda ayni fiyati okur."""

from __future__ import annotations

import json
import uuid
from pathlib import Path

import pytest

from db.connection import connect
from similarity.pipeline import CURRENT_PRICES

pytestmark = pytest.mark.integration

CASES = json.loads(
    (
        Path(__file__).resolve().parents[3] / "packages/db/test-fixtures/purchasable-price-cases.json"
    ).read_text(encoding="utf-8")
)["cases"]


@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
def test_current_price_matches_shared_rule(case: dict) -> None:
    key = f"pp-{uuid.uuid4().hex}"
    with connect() as conn:
        product_id = conn.execute(
            "INSERT INTO product (slug, title) VALUES (%s, %s) RETURNING id", (key, key)
        ).fetchone()[0]
        for index, offer in enumerate(case["offers"]):
            merchant_id = conn.execute(
                "INSERT INTO merchant (slug, name, domain, source_type, trust_score)"
                " VALUES (%s, %s, %s, 'xml_feed', %s) RETURNING id",
                (f"{key}-{index}", key, f"{key}-{index}.example.test", offer.get("trust", 50)),
            ).fetchone()[0]
            state = offer.get("stockState")
            conn.execute(
                "INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw,"
                " currency, current_price, shipping_cost, free_shipping_threshold, in_stock,"
                " attributes_raw)"
                " VALUES (%s, %s, %s, %s, %s, 'TRY', %s, %s, %s, %s, %s::jsonb)",
                (
                    merchant_id,
                    product_id,
                    f"{key}-{index}",
                    f"https://example.test/{key}/{index}",
                    key,
                    offer["price"],
                    offer.get("shipping"),
                    offer.get("freeThreshold"),
                    offer["inStock"],
                    json.dumps({"stock_state": state} if state else {}),
                ),
            )
        row = conn.execute(CURRENT_PRICES, {"product_ids": [product_id]}).fetchone()
        conn.rollback()
    assert row == (product_id, case["expected"])
