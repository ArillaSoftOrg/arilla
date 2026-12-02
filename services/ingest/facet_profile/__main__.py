"""Kategori facet profili (plan F2, migration 0129).

python -m facet_profile status                       # YALNIZCA OKUR: profil sayisi, en eski hesap
python -m facet_profile build --confirm [--sample-rows 500000] [--min-products 30]
                                        [--statement-timeout-s 600]

`build` yayindaki urunlerden TABLESAMPLE ile ornek alir, kategori basina ozet hesaplar ve
`category_facet_profile`a UPSERT eder. Fiyat: urunun TRY `min_price`i; yoksa en dusuk aktif USD
teklifi guncel TCMB satis kuruyla YAKLASIK kurusa cevrilir (karar 0129/0205 ile ayni yaklasim; kur
yoksa fiyat sayilmaz). `--confirm` olmadan yazmaz. Ayni anda tek kosu (danisma kilidi). Okuma tek
islemde, salt okunur; yazim ayri kisa islemde. Model ve ucretli cagri yoktur.
"""

from __future__ import annotations

import argparse
import sys

from db import job_run
from db.connection import connect
from facet_profile.profile import CategoryAccumulator

_LOCK_KEY = 0x0129_FACE  # danisma kilidi (tek kosu)

_SAMPLE_SQL = """
WITH fx AS (
  SELECT f.rate FROM fx_rate f
   WHERE f.source = 'tcmb' AND f.base = 'USD' AND f.quote = 'TRY'
     AND f.rate_kind = 'forex_selling'
     AND f.effective_date >= (now() AT TIME ZONE 'UTC')::date - 7
   ORDER BY f.effective_date DESC LIMIT 1
)
SELECT p.category_id,
       COALESCE(
         p.min_price,
         (SELECT round(min(o.current_price) * (SELECT rate FROM fx))::bigint
            FROM offer o
           WHERE o.product_id = p.id AND o.is_active AND o.currency = 'USD'
             AND o.current_price > 0)
       ) AS price_kurus,
       b.name AS brand,
       p.color,
       p.attributes
  FROM product p TABLESAMPLE SYSTEM (%(pct)s)
  LEFT JOIN brand b ON b.id = p.brand_id
 WHERE p.publication_state = 'published' AND p.category_id IS NOT NULL
"""

_UPSERT_SQL = """
INSERT INTO category_facet_profile (
  category_id, profile_version, product_count, sample_size, priced_share,
  price_p10, price_p25, price_p50, price_p75, price_p90,
  top_brands, brand_fill, color_fill, attributes, computed_at
) VALUES (
  %(category_id)s, %(profile_version)s, %(product_count)s, %(sample_size)s, %(priced_share)s,
  %(price_p10)s, %(price_p25)s, %(price_p50)s, %(price_p75)s, %(price_p90)s,
  %(top_brands)s::jsonb, %(brand_fill)s, %(color_fill)s, %(attributes)s::jsonb, now()
)
ON CONFLICT (category_id) DO UPDATE SET
  profile_version = EXCLUDED.profile_version, product_count = EXCLUDED.product_count,
  sample_size = EXCLUDED.sample_size, priced_share = EXCLUDED.priced_share,
  price_p10 = EXCLUDED.price_p10, price_p25 = EXCLUDED.price_p25, price_p50 = EXCLUDED.price_p50,
  price_p75 = EXCLUDED.price_p75, price_p90 = EXCLUDED.price_p90,
  top_brands = EXCLUDED.top_brands, brand_fill = EXCLUDED.brand_fill,
  color_fill = EXCLUDED.color_fill, attributes = EXCLUDED.attributes,
  computed_at = EXCLUDED.computed_at
"""


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m facet_profile")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("status")
    build = sub.add_parser("build")
    build.add_argument("--confirm", action="store_true")
    build.add_argument("--sample-rows", type=int, default=500_000)
    build.add_argument("--min-products", type=int, default=30)
    build.add_argument("--statement-timeout-s", type=int, default=600)
    return parser


def _status() -> int:
    with connect() as conn:
        row = conn.execute(
            "SELECT count(*), min(computed_at), max(computed_at) FROM category_facet_profile"
        ).fetchone()
        print(f"profil: {row[0]} kategori | en eski {row[1]} | en yeni {row[2]}")
    return 0


def sample_percent(published: int, sample_rows: int) -> float:
    """Hedef ornek satirina gore TABLESAMPLE yuzdesi (0.01..100)."""
    if published <= 0:
        return 100.0
    return max(0.01, min(100.0, round(sample_rows * 100.0 / published, 4)))


def build_profiles(
    rows: list[tuple[int, int | None, str | None, str | None, dict | None]],
    pct: float,
    min_products: int,
) -> list[dict]:
    """Ornek satirlardan tablo satirlari (saf; testlenir)."""
    accumulators: dict[int, CategoryAccumulator] = {}
    for category_id, price, brand, color, attributes in rows:
        accumulators.setdefault(int(category_id), CategoryAccumulator()).add(
            price, brand, color, attributes
        )
    scale = 100.0 / pct if pct > 0 else 1.0
    out = []
    for category_id, acc in accumulators.items():
        estimated = round(acc.count * scale)
        if estimated < min_products:
            continue
        out.append(acc.build(category_id, estimated))
    return out


def _build(args: argparse.Namespace) -> int:
    import json

    if not args.confirm:
        print("--confirm olmadan yazilmaz (yalniz okumak icin: status)", file=sys.stderr)
        return 2
    with job_run.track("facet_profile", outcomes=True) as run, connect() as conn:
        locked = conn.execute("SELECT pg_try_advisory_lock(%s)", (_LOCK_KEY,)).fetchone()[0]
        if not locked:
            return run.set_outcome("skipped_locked", "another_run")
        try:
            published = conn.execute(
                "SELECT reltuples::bigint FROM pg_class WHERE relname = 'product'"
            ).fetchone()[0]
            pct = sample_percent(int(published or 0), args.sample_rows)
            conn.execute("SET LOCAL transaction_read_only = on")
            conn.execute(f"SET LOCAL statement_timeout = '{int(args.statement_timeout_s)}s'")
            rows = conn.execute(_SAMPLE_SQL, {"pct": pct}).fetchall()
            conn.rollback()
            profiles = build_profiles(rows, pct, args.min_products)
            run.detail.update(sample_rows=len(rows), sample_pct=pct, categories=len(profiles))
            if not profiles:
                return run.set_outcome("no_input", "no_published_categories")
            with conn.transaction():
                for profile in profiles:
                    conn.execute(
                        _UPSERT_SQL,
                        {
                            **profile,
                            "top_brands": json.dumps(profile["top_brands"], ensure_ascii=False),
                            "attributes": json.dumps(profile["attributes"], ensure_ascii=False),
                        },
                    )
            print(f"{len(profiles)} kategori profili yazildi (ornek {len(rows)} satir, %{pct})")
            return run.set_outcome("completed")
        finally:
            conn.execute("SELECT pg_advisory_unlock(%s)", (_LOCK_KEY,))


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    if args.command == "status":
        return _status()
    return _build(args)


if __name__ == "__main__":
    sys.exit(main())
