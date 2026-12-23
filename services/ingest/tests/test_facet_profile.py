"""Kategori facet profili saf hesaplari (plan F2, migration 0129). DB yok."""

from __future__ import annotations

from facet_profile.__main__ import build_profiles, sample_percent
from facet_profile.profile import (
    MAX_ATTRIBUTES,
    MAX_BRANDS,
    PRICE_RESERVOIR,
    CategoryAccumulator,
    percentile,
)


def test_percentile_matches_nearest_rank():
    values = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]
    assert percentile(values, 10) == 10
    assert percentile(values, 50) == 50
    assert percentile(values, 90) == 90
    assert percentile([7], 99) == 7


def test_accumulator_builds_ordered_percentiles_and_shares():
    acc = CategoryAccumulator()
    for i in range(100):
        acc.add(
            price_kurus=(i + 1) * 1000 if i % 4 else None,
            brand="Lenovo" if i % 2 else ("HP" if i % 3 else None),
            color="siyah" if i % 5 == 0 else None,
            attributes={"RAM": "16 GB" if i % 2 else "8 gb", "boş": None, "liste": [1, 2]},
        )
    row = acc.build(category_id=7, product_count=1000)
    assert row["product_count"] == 1000 and row["sample_size"] == 100
    assert row["priced_share"] == 0.75
    prices = [row[f"price_p{p}"] for p in (10, 25, 50, 75, 90)]
    assert prices == sorted(prices) and prices[0] > 0
    assert row["top_brands"][0] == {"brand": "Lenovo", "share": 0.5}
    assert row["color_fill"] == 0.2
    ram = row["attributes"]["ram"]
    assert ram["fill"] == 1.0
    assert {v["value"] for v in ram["values"]} == {"16 gb", "8 gb"}
    assert "boş" not in row["attributes"] and "liste" not in row["attributes"]


def test_limits_hold_for_wide_categories():
    acc = CategoryAccumulator()
    for i in range(PRICE_RESERVOIR * 2):
        acc.add(i + 1, f"brand{i % 30}", None, {f"k{i % 40}": f"v{i % 300}"})
    row = acc.build(1, PRICE_RESERVOIR * 2)
    assert len(acc.prices) == PRICE_RESERVOIR
    assert len(row["top_brands"]) <= MAX_BRANDS
    assert len(row["attributes"]) <= MAX_ATTRIBUTES


def test_empty_prices_give_null_percentiles():
    acc = CategoryAccumulator()
    acc.add(None, None, None, None)
    row = acc.build(3, 50)
    assert row["price_p50"] is None and row["priced_share"] == 0.0


def test_build_profiles_scales_counts_and_drops_small_categories():
    rows = [(1, 1000, "A", None, {}) for _ in range(40)] + [(2, 500, None, None, {})]
    profiles = build_profiles(rows, pct=10.0, min_products=30)
    by_id = {p["category_id"]: p for p in profiles}
    assert by_id[1]["product_count"] == 400 and by_id[1]["sample_size"] == 40
    assert 2 not in by_id  # tahmini 10 urun < 30


def test_sample_percent_bounds():
    assert sample_percent(0, 500_000) == 100.0
    assert sample_percent(1_000_000, 500_000) == 50.0
    assert sample_percent(14_500_000, 500_000) == round(500_000 * 100 / 14_500_000, 4)
    assert sample_percent(10**12, 1) == 0.01
