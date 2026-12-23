"""Kaynak urun kimligi: okuma, rapor, yazma, geri alma (karar 0297).

python -m resolve.model_identity_run report [--limit 5000] [--file ornek.jsonl] [--top 20]
                                          # YALNIZCA OKUR (uretimde guvenle calisir)
python -m resolve.model_identity_run apply --confirm --local-only      # yerel veritabani
python -m resolve.model_identity_run apply --confirm --allow-production --limit 31  # <=50 urun
python -m resolve.model_identity_run undo  --confirm --local-only --resolver-version N

Urun BIRLESTIRMEZ, `product_identity`/`product`/`canonical_variant` tablolarina YAZMAZ.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from pathlib import Path

import psycopg

from attributes.vocab import load_map, load_vocab
from classify.brand_link import NotLocalError, assert_local
from classify.brands import clean_source_brand
from db.connection import connect
from resolve import model_identity as mi

SOURCE = "trendyol"
#: Uretimde yazma YALNIZ kucuk referans kumesi icindir (genel kilit acilmaz).
PRODUCTION_MAX_ROWS = 50

SELECT_SNAPSHOTS = """
SELECT DISTINCT ON (s.external_id) s.id, s.external_id, o.title_raw, o.brand_raw,
       s.category_name_path,
       s.product_code, s.group_external_id, s.slicing, s.variants, s.attributes, s.observed_at,
       o.id, p.id
  FROM source_product_snapshot s
  JOIN offer o ON o.merchant_id = (SELECT id FROM merchant WHERE slug = %(source)s)
              AND o.external_id = s.external_id
  LEFT JOIN product p ON p.source_offer_id = o.id
                     AND p.source_merchant_id = (SELECT id FROM merchant WHERE slug = %(source)s)
 WHERE s.source = %(source)s
 ORDER BY s.external_id, s.observed_at DESC, s.id DESC
 LIMIT %(limit)s
"""


@dataclass(frozen=True)
class Row:
    snapshot_id: int | None
    observed_at: object | None
    inp: mi.IdentityInput
    #: Kaynak teklif -> urun bagi dogrulandi mi: True | False | None (kontrol edilmedi: fikstur).
    bound: bool | None = None


def _variant(raw: dict) -> mi.VariantInput:
    return mi.VariantInput(
        raw.get("itemNumber"), raw.get("barcodeRaw"), raw.get("gtin"), raw.get("label")
    )


def row_from_json(
    data: dict,
    *,
    source: str = SOURCE,
    snapshot_id: int | None = None,
    observed_at: object | None = None,
    vocab=None,
    key_map=None,
) -> Row:
    """Kayitli/DB satiri -> girdi. Marka, kaynak markasindan TEMIZLENIR (baslik markasi degil)."""
    path = tuple(data.get("category_path") or ())
    attrs = list(data.get("attributes") or [])
    brand = clean_source_brand(data.get("brand"))
    values = mi.attribute_values(attrs, " > ".join(path), vocab, key_map)
    raw_attrs = tuple(
        (str(a.get("keyName") or ""), str(a.get("valueName") or ""))
        for a in attrs
        if str(a.get("keyName") or "").strip().lower() in {"tip", "koku türü", "form"}
    )
    return Row(
        snapshot_id,
        observed_at,
        mi.IdentityInput(
            source=source,
            external_id=str(data["external_id"]),
            title=str(data.get("title") or ""),
            brand_name=brand,
            category_path=path,
            product_code=data.get("product_code"),
            group_external_id=data.get("group_external_id"),
            slicing={str(k): str(v) for k, v in (data.get("slicing") or {}).items()},
            variants=tuple(_variant(v) for v in (data.get("variants") or [])),
            attributes=values,
            raw_attributes=raw_attrs,
        ),
    )


def read_fixture(path: Path) -> Iterator[Row]:
    vocab = load_vocab()
    key_map = load_map(SOURCE, vocab)
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            yield row_from_json(json.loads(line), vocab=vocab, key_map=key_map)


def read_db(conn: psycopg.Connection, *, limit: int = 5000) -> list[Row]:
    vocab = load_vocab()
    key_map = load_map(SOURCE, vocab)
    with conn.cursor() as cur:
        cur.execute(SELECT_SNAPSHOTS, {"source": SOURCE, "limit": limit})
        rows = cur.fetchall()
    conn.rollback()
    out: list[Row] = []
    for (
        sid,
        ext,
        title,
        brand,
        path,
        code,
        group,
        slicing,
        variants,
        attrs,
        observed,
        offer_id,
        product_id,
    ) in rows:
        data = {
            "external_id": ext,
            "title": title,
            "brand": brand,
            "category_path": list(path or []),
            "product_code": code,
            "group_external_id": group,
            "slicing": slicing or {},
            "variants": variants or [],
            "attributes": attrs or [],
        }
        row = row_from_json(
            data, snapshot_id=int(sid), observed_at=observed, vocab=vocab, key_map=key_map
        )
        out.append(
            Row(
                row.snapshot_id,
                row.observed_at,
                row.inp,
                bound=offer_id is not None and product_id is not None,
            )
        )
    return out


@dataclass
class Report:
    identities: list[mi.SourceIdentity]
    statuses: Counter[str] = field(default_factory=Counter)
    code_basis: Counter[str] = field(default_factory=Counter)
    uncertainties: Counter[str] = field(default_factory=Counter)
    gtin_status: Counter[str] = field(default_factory=Counter)


def build_report(identities: Iterable[mi.SourceIdentity]) -> Report:
    items = list(identities)
    report = Report(items)
    for i in items:
        report.statuses[i.status] += 1
        report.code_basis[(i.model_code or {}).get("basis", "none")] += 1
        for u in i.uncertainties:
            report.uncertainties[u.split(":")[0] if u.startswith("missing_axis") else u] += 1
        for v in i.variants:
            report.gtin_status[v["gtin_status"]] += 1
    return report


UPSERT = """
INSERT INTO source_product_identity AS t
    (source, external_id, snapshot_id, status, identity_key, model_code, model_code_basis,
     model_version, family, configuration, variant_axes, variants, source_codes, gtins,
     compatibility, uncertainties, evidence, resolver_version, observed_at)
VALUES (%(source)s, %(external_id)s, %(snapshot_id)s, %(status)s, %(identity_key)s, %(model_code)s,
        %(basis)s, %(model_version)s, %(family)s::jsonb, %(configuration)s::jsonb,
        %(variant_axes)s::jsonb, %(variants)s::jsonb, %(source_codes)s::jsonb, %(gtins)s,
        %(compatibility)s::jsonb, %(uncertainties)s, %(evidence)s::jsonb, %(version)s,
        COALESCE(%(observed_at)s::timestamptz, now()))
ON CONFLICT (source, external_id) DO UPDATE
   SET snapshot_id = EXCLUDED.snapshot_id, status = EXCLUDED.status,
       identity_key = EXCLUDED.identity_key, model_code = EXCLUDED.model_code,
       model_code_basis = EXCLUDED.model_code_basis, model_version = EXCLUDED.model_version,
       family = EXCLUDED.family, configuration = EXCLUDED.configuration,
       variant_axes = EXCLUDED.variant_axes, variants = EXCLUDED.variants,
       source_codes = EXCLUDED.source_codes, gtins = EXCLUDED.gtins,
       compatibility = EXCLUDED.compatibility, uncertainties = EXCLUDED.uncertainties,
       evidence = EXCLUDED.evidence, resolver_version = EXCLUDED.resolver_version,
       observed_at = EXCLUDED.observed_at, written_at = now()
 WHERE (t.status, t.identity_key, t.configuration, t.variants, t.gtins, t.uncertainties,
        t.model_code, t.model_code_basis, t.resolver_version, t.family, t.evidence)
       IS DISTINCT FROM
       (EXCLUDED.status, EXCLUDED.identity_key, EXCLUDED.configuration, EXCLUDED.variants,
        EXCLUDED.gtins, EXCLUDED.uncertainties, EXCLUDED.model_code, EXCLUDED.model_code_basis,
        EXCLUDED.resolver_version, EXCLUDED.family, EXCLUDED.evidence)
"""


def _dump(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True)


@dataclass
class ApplyCounts:
    rows: int = 0
    written: int = 0
    skipped_unbound: int = 0  # kaynak teklif/urun bagi dogrulanamadi: yazilmaz
    skipped_partial: int = 0  # onceki kayda gore eksik/kismi: onceki kayit korunur


SELECT_EXISTING = """
SELECT jsonb_array_length(variants), (SELECT count(*) FROM jsonb_object_keys(configuration)),
       model_code_basis, cardinality(gtins)
  FROM source_product_identity WHERE source = %s AND external_id = %s
"""


def is_partial(existing: tuple | None, new: mi.SourceIdentity) -> bool:
    """Yeni kimlik, ayni kaynak urunun onceki kaydindan belirgin EKSIKSE (kismi snapshot):
    varyant sayisi yariya/altina, konfigurasyon ekseni ya da dogrulanmis GTIN azalmissa ya da
    basliktan dogrulanmis model kodu kaybolmussa. Onceki gecerli kayit korunur."""
    if existing is None:
        return False
    old_variants, old_axes, old_basis, old_gtins = existing
    code = (new.model_code or {}).get("basis")
    return (
        len(new.variants) < old_variants * 0.5
        or len(new.configuration) < old_axes
        or len(new.gtins) < old_gtins * 0.5
        or (old_basis == mi.CODE_TITLE_CONFIRMED and code != mi.CODE_TITLE_CONFIRMED)
    )


def _guard_write(conn: psycopg.Connection, count: int, allow_production: bool) -> None:
    if not allow_production:
        assert_local(conn)
    elif count > PRODUCTION_MAX_ROWS:
        raise NotLocalError(
            f"uretimde en fazla {PRODUCTION_MAX_ROWS} kaynak urun yazilir (istenen {count})"
        )


def apply_rows(
    conn: psycopg.Connection,
    rows: list[Row],
    *,
    allow_production: bool = False,
    accept_shrink: bool = False,
) -> ApplyCounts:
    """Yerel veritabani; uretimde YALNIZ `allow_production` ve en fazla `PRODUCTION_MAX_ROWS` urun.
    Yalniz `source_product_identity`ye yazar (product/offer/GTIN/MPN/marka degismez; birlestirme
    yok). Baglanamayan (`bound=False`) ve onceki kayda gore kismi kimlik yazilmaz."""
    _guard_write(conn, len(rows), allow_production)
    counts = ApplyCounts(rows=len(rows))
    with conn.cursor() as cur:
        for row in rows:
            if row.bound is False:
                counts.skipped_unbound += 1
                continue
            ident = mi.build_identity(row.inp)
            cur.execute(SELECT_EXISTING, (ident.source, ident.external_id))
            if not accept_shrink and is_partial(cur.fetchone(), ident):
                counts.skipped_partial += 1
                continue
            code = ident.model_code or {}
            cur.execute(
                UPSERT,
                {
                    "source": ident.source,
                    "external_id": ident.external_id,
                    "snapshot_id": row.snapshot_id,
                    "status": ident.status,
                    "identity_key": ident.identity_key,
                    "model_code": code.get("value"),
                    "basis": code.get("basis"),
                    "model_version": ident.model_version,
                    "family": _dump(ident.family),
                    "configuration": _dump(ident.configuration),
                    "variant_axes": _dump(ident.variant_axes),
                    "variants": _dump(ident.variants),
                    "source_codes": _dump(ident.source_codes),
                    "gtins": ident.gtins,
                    "compatibility": _dump(ident.compatibility),
                    "uncertainties": ident.uncertainties,
                    "evidence": _dump(ident.evidence),
                    "version": ident.resolver_version,
                    "observed_at": row.observed_at,
                },
            )
            counts.written += cur.rowcount
    return counts


def undo(
    conn: psycopg.Connection,
    *,
    resolver_version: int,
    source: str = SOURCE,
    allow_production: bool = False,
) -> int:
    """Yalniz o kaynagin ve surumun satirlarini siler; uretimde en fazla `PRODUCTION_MAX_ROWS`."""
    if not allow_production:
        assert_local(conn)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT count(*) FROM source_product_identity "
            "WHERE source = %s AND resolver_version = %s",
            (source, resolver_version),
        )
        _guard_write(conn, int(cur.fetchone()[0]), allow_production)  # type: ignore[index]
        cur.execute(
            "DELETE FROM source_product_identity WHERE source = %s AND resolver_version = %s",
            (source, resolver_version),
        )
        return cur.rowcount


def _print(report: Report, top: int) -> None:
    print(f"kaynak urun {len(report.identities)}; cozumleyici surumu {mi.RESOLVER_VERSION}")
    print("durum:", dict(report.statuses.most_common()))
    print("model kodu dayanagi:", dict(report.code_basis.most_common()))
    print("varyant GTIN durumu:", dict(report.gtin_status.most_common()))
    print("belirsizlikler:")
    for name, n in report.uncertainties.most_common(top):
        print(f"  {n:>4}  {name}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="model_identity_run")
    parser.add_argument("action", choices=["report", "apply", "undo"])
    parser.add_argument("--limit", type=int, default=5000)
    parser.add_argument("--top", type=int, default=20)
    parser.add_argument("--file", type=Path, default=None)
    parser.add_argument("--confirm", action="store_true")
    parser.add_argument("--local-only", action="store_true")
    parser.add_argument("--resolver-version", type=int, default=None)
    parser.add_argument(
        "--allow-production",
        action="store_true",
        help="uretimde yaz: yalniz kucuk referans kumesi (en fazla 50 urun); genel kilit degil",
    )
    parser.add_argument(
        "--accept-shrink", action="store_true", help="kismi kaydi insan onayiyla kabul et"
    )
    args = parser.parse_args(argv)
    if args.action != "report":
        ok = args.confirm and (args.local_only != args.allow_production)
        if not ok:
            print(
                "yazmak icin --confirm ve --local-only YA DA --allow-production gerekli",
                file=sys.stderr,
            )
            return 2
        if args.allow_production and args.limit > PRODUCTION_MAX_ROWS:
            print(
                f"--allow-production icin --limit en fazla {PRODUCTION_MAX_ROWS}", file=sys.stderr
            )
            return 2
    if args.action == "report" and args.file is not None:
        _print(build_report(mi.build_identity(r.inp) for r in read_fixture(args.file)), args.top)
        return 0
    with connect() as conn:
        if args.action == "undo":
            if args.resolver_version is None:
                print("--resolver-version gerekli", file=sys.stderr)
                return 2
            deleted = undo(
                conn,
                resolver_version=args.resolver_version,
                allow_production=args.allow_production,
            )
            print(f"silinen satir {deleted}")
            return 0
        rows = read_db(conn, limit=args.limit)
        if args.action == "apply":
            counts = apply_rows(
                conn,
                rows,
                allow_production=args.allow_production,
                accept_shrink=args.accept_shrink,
            )
            print(
                f"YAZILDI: urun {counts.rows} yazilan/guncellenen {counts.written} "
                f"baglanamayan {counts.skipped_unbound} kismi {counts.skipped_partial}"
            )
        _print(build_report(mi.build_identity(r.inp) for r in rows), args.top)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
