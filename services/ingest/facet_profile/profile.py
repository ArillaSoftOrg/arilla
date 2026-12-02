"""Kategori facet profili hesaplari (saf; DB yok). Plan F2, migration 0129.

Akis: ornek satirlar tek tek `CategoryAccumulator`a eklenir, sonunda `build()` tablo satirini verir.
Bellek sinirli: fiyat ornegi kategori basina rezervuar (varsayilan 5000), oznitelik
degerleri anahtar basina en fazla 200 farkli deger tutar. Kisisel veri yok; yalniz katalog ozeti.
"""

from __future__ import annotations

import random
from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

PROFILE_VERSION = 1
MAX_BRANDS = 10
MAX_ATTRIBUTES = 12
MAX_VALUES = 5
MAX_DISTINCT_VALUES = 200
PRICE_RESERVOIR = 5000
MIN_ATTRIBUTE_FILL = 0.05
_PERCENTILES = (10, 25, 50, 75, 90)


def percentile(sorted_values: list[int], p: float) -> int:
    """En yakin sira yuzdeligi (TS `percentileOf` ile ayni tanim)."""
    if not sorted_values:
        raise ValueError("empty")
    index = min(len(sorted_values) - 1, max(0, -(-p * len(sorted_values) // 100) - 1))
    return sorted_values[int(index)]


def _clean_value(value: Any) -> str | None:
    if value is None or isinstance(value, (dict, list)):
        return None
    text = " ".join(str(value).split()).strip().lower()
    return text[:60] if text else None


@dataclass
class CategoryAccumulator:
    rng: random.Random = field(default_factory=lambda: random.Random(42))
    count: int = 0
    priced: int = 0
    prices: list[int] = field(default_factory=list)
    brands: Counter[str] = field(default_factory=Counter)
    branded: int = 0
    colored: int = 0
    attr_fill: Counter[str] = field(default_factory=Counter)
    attr_values: dict[str, Counter[str]] = field(default_factory=dict)

    def add(
        self,
        price_kurus: int | None,
        brand: str | None,
        color: str | None,
        attributes: Mapping[str, Any] | None,
    ) -> None:
        self.count += 1
        if price_kurus is not None and price_kurus > 0:
            self.priced += 1
            if len(self.prices) < PRICE_RESERVOIR:
                self.prices.append(int(price_kurus))
            else:
                slot = self.rng.randrange(self.priced)
                if slot < PRICE_RESERVOIR:
                    self.prices[slot] = int(price_kurus)
        if brand:
            self.branded += 1
            self.brands[brand.strip()] += 1
        if color and color.strip():
            self.colored += 1
        for key, raw in (attributes or {}).items():
            value = _clean_value(raw)
            name = str(key).strip().lower()[:40]
            if not name or value is None:
                continue
            self.attr_fill[name] += 1
            values = self.attr_values.setdefault(name, Counter())
            if value in values or len(values) < MAX_DISTINCT_VALUES:
                values[value] += 1

    def build(self, category_id: int, product_count: int) -> dict[str, Any]:
        """Tablo satiri. `product_count` tahmini katalog sayisidir (ornek >= degil)."""
        n = self.count
        total = max(product_count, n)
        row: dict[str, Any] = {
            "category_id": category_id,
            "profile_version": PROFILE_VERSION,
            "product_count": total,
            "sample_size": n,
            "priced_share": round(self.priced / n, 4) if n else 0.0,
            "brand_fill": round(self.branded / n, 4) if n else 0.0,
            "color_fill": round(self.colored / n, 4) if n else 0.0,
            "top_brands": [
                {"brand": brand, "share": round(count / n, 4)}
                for brand, count in self.brands.most_common(MAX_BRANDS)
            ]
            if n
            else [],
        }
        prices = sorted(self.prices)
        for p in _PERCENTILES:
            row[f"price_p{p}"] = percentile(prices, p) if prices else None
        attributes: dict[str, Any] = {}
        if n:
            for key, filled in self.attr_fill.most_common():
                fill = filled / n
                if fill < MIN_ATTRIBUTE_FILL or len(attributes) >= MAX_ATTRIBUTES:
                    continue
                values = self.attr_values.get(key, Counter())
                attributes[key] = {
                    "fill": round(fill, 4),
                    "values": [
                        {"value": value, "share": round(count / filled, 4)}
                        for value, count in values.most_common(MAX_VALUES)
                    ],
                }
        row["attributes"] = attributes
        return row
