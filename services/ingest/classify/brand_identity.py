"""Marka kimligi: kaynak markasi <-> kanonik marka (karar 0296).

Mevcut altyapiyi yeniden kullanir (yeni paralel sistem YOK): `brand` tablosu kanonik markadir;
`brands.brand_key/clean_source_brand/find_title_brand` ve `brand_link.BrandIndex/is_seller_like`
degismeden kullanilir. Yeni olan: magazanin marka KIMLIGI (Trendyol `brand.id` / `webBrand.id`) ile
kanonik marka arasindaki iz (`source_brand`) ve insan onayli takma ad (`brand_alias`).

Kurallar (hepsi deterministik; model yok):
- Kaynak markasi ONCELIKLI kanittir ama mutlak degildir: ad temizlenir (junk/satici elenir),
  `brand_key` ile (aksansiz, kucuk harf, yalniz harf/rakam) mevcut markaya TAM eslesirse baglanir.
  Bulanik eslesme yok. Ayni anahtara birden cok `brand` satiri ya da ayni kaynak kimliginin farkli
  adlari/vitrin kimlikleri = belirsiz/celiskili: BIRLESTIRILMEZ (`brand_id` NULL).
- Takma ad (`brand_alias`, yalniz `approved`) once uygulanir; belirsiz anahtari insan karari cozer.
- Baslik tek basina marka kaniti DEGILDIR: yalniz bilgidir (baslik markasi kaynakla celisiyor mu;
  "... icin/for X" uyumluluk markasi urun markasi degildir). Baslik hicbir zaman baglanti uretmez.
- Yazma yalniz yerel veritabaninda (`assert_local`); mevcut `source_brand` insan satiri (`manual`)
  ezilmez. Geri alma: `undo(resolver_version)`.
"""

from __future__ import annotations

import json
from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field

import psycopg

from classify.brand_link import BrandIndex, NotLocalError, assert_local, is_seller_like
from classify.brands import brand_key, clean_source_brand, find_title_brand

RESOLVER_VERSION = 1
SOURCE = "trendyol"
#: Uretimde yazma YALNIZ kucuk, belirli bir referans kumesi icindir (genel kilit acilmaz): en fazla
#: bu kadar kaynak marka kimligi ve gozlem; `allow_production` acikca verilmedikce yerel kalir.
PRODUCTION_MAX_BRANDS = 50

LINKED = "linked"
UNLINKED = "unlinked"  # temiz ama eslesen kanonik marka yok (marka ACILMAZ)
AMBIGUOUS = "ambiguous"  # ayni anahtara birden cok kanonik marka
JUNK = "junk"  # bos / anlamsiz / "No Brand"
SELLER = "seller"  # satici/magaza adi gibi
CONFLICT = "conflict"  # ayni kaynak kimligi farkli ad ya da farkli vitrin kimligi

BASIS_NAME_KEY = "name_key"
BASIS_ALIAS = "alias"
BASIS_NONE = "none"


@dataclass(frozen=True)
class Observation:
    """Bir urunden gozlenen kaynak marka bilgisi."""

    source_brand_id: int
    web_brand_id: int | None
    name_raw: str | None
    title: str | None = None
    accessory: bool = False
    product_brand_id: int | None = None  # bugun `product.brand_id` (karsilastirma icin)


@dataclass(frozen=True)
class Alias:
    brand_id: int
    key: str
    source: str | None


class AliasIndex:
    """Yalniz `approved` takma adlar; magazaya ozel olan genel olana ustundur."""

    def __init__(self, aliases: Iterable[Alias] = ()) -> None:
        self._global: dict[str, int] = {}
        self._scoped: dict[tuple[str, str], int] = {}
        for a in aliases:
            if a.source is None:
                self._global[a.key] = a.brand_id
            else:
                self._scoped[(a.source, a.key)] = a.brand_id

    def lookup(self, source: str, key: str) -> int | None:
        return self._scoped.get((source, key), self._global.get(key))

    @classmethod
    def load(cls, conn: psycopg.Connection) -> AliasIndex:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT brand_id, alias_key, source FROM brand_alias WHERE status = 'approved'"
            )
            rows = [Alias(int(b), str(k), s) for b, k, s in cur.fetchall()]
        conn.rollback()
        return cls(rows)


@dataclass(frozen=True)
class Decision:
    source_brand_id: int
    status: str
    basis: str
    brand_id: int | None
    name_raw: str
    name_key: str
    web_brand_id: int | None
    evidence: dict = field(default_factory=dict)


def _decide_name(
    raw: str | None,
    source: str,
    index: BrandIndex,
    aliases: AliasIndex,
    merchant_name: str | None,
) -> tuple[str, str, int | None, str, str]:
    """(durum, dayanak, brand_id, temiz_ad, anahtar) tek bir ham ad icin."""
    if raw is None or not raw.strip():
        return JUNK, BASIS_NONE, None, "", ""
    clean = clean_source_brand(raw, merchant_name=merchant_name)
    if clean is None:
        return JUNK, BASIS_NONE, None, " ".join(raw.split()), brand_key(raw)
    key = brand_key(clean)
    if is_seller_like(clean):
        return SELLER, BASIS_NONE, None, clean, key
    alias_id = aliases.lookup(source, key)
    if alias_id is not None:
        return LINKED, BASIS_ALIAS, alias_id, clean, key
    if key in index.ambiguous:
        return AMBIGUOUS, BASIS_NONE, None, clean, key
    found = index.unique.get(key)
    if found is not None:
        return LINKED, BASIS_NAME_KEY, found, clean, key
    return UNLINKED, BASIS_NONE, None, clean, key


def resolve_source_brand(
    observations: list[Observation],
    index: BrandIndex,
    aliases: AliasIndex | None = None,
    *,
    source: str = SOURCE,
    merchant_name: str | None = None,
) -> Decision:
    """Ayni `source_brand_id` icin tum gozlemlerden TEK karar."""
    if not observations:
        raise ValueError("gozlem yok")
    aliases = aliases or AliasIndex()
    sid = observations[0].source_brand_id
    per_name = [
        _decide_name(o.name_raw, source, index, aliases, merchant_name) for o in observations
    ]
    web_ids = {o.web_brand_id for o in observations if o.web_brand_id is not None}
    first_clean = next((p for p in per_name if p[3]), per_name[0])
    evidence: dict = {"observations": len(observations)}
    evidence["raw_names"] = sorted({" ".join((o.name_raw or "").split()) for o in observations})[:5]

    # Celiski: ayni kaynak kimligi farkli markaya/adlara ya da farkli vitrin kimligine gider.
    named = (LINKED, UNLINKED, AMBIGUOUS)
    # Kimlik: baglananlar kanonik markayla, digerleri ad anahtariyla (takma ad ayni markaya gider).
    distinct_links = {(p[0], p[2] if p[0] == LINKED else p[4]) for p in per_name if p[0] in named}
    distinct_keys = {p[4] for p in per_name if p[0] in named}
    if len(web_ids) > 1:
        evidence["web_brand_ids"] = sorted(web_ids)
        return _decision(sid, CONFLICT, BASIS_NONE, None, first_clean, web_ids, evidence)
    if len(distinct_links) > 1:
        evidence["keys"] = sorted(distinct_keys)
        return _decision(sid, CONFLICT, BASIS_NONE, None, first_clean, web_ids, evidence)

    status, basis, brand_id, _clean, _key = first_clean
    # Baslik yalniz bilgi: kaynakla celisiyor mu, uyumluluk markasi var mi. ASLA baglanti uretmez.
    titles = [o for o in observations if o.title]
    if titles:
        finding = find_title_brand(titles[0].title or "", accessory=titles[0].accessory)
        if finding.brand is not None:
            evidence["title_brand"] = finding.brand
            if status == LINKED and brand_key(finding.brand) != _key:
                evidence["title_disagrees"] = True
        if finding.compatible:
            evidence["compatibility_brands"] = list(finding.compatible)
        if status in (JUNK, UNLINKED, AMBIGUOUS) and finding.brand is not None:
            evidence["title_only_not_linked"] = True
    existing = {o.product_brand_id for o in observations if o.product_brand_id is not None}
    if existing:
        evidence["product_brand_ids"] = sorted(existing)
        if status == LINKED and existing != {brand_id}:
            evidence["product_brand_differs"] = True
    return _decision(sid, status, basis, brand_id, first_clean, web_ids, evidence)


def _decision(
    sid: int,
    status: str,
    basis: str,
    brand_id: int | None,
    named: tuple[str, str, int | None, str, str],
    web_ids: set[int],
    evidence: dict,
) -> Decision:
    web = next(iter(web_ids)) if len(web_ids) == 1 else None
    return Decision(
        sid,
        status,
        basis,
        brand_id if status == LINKED else None,
        named[3][:120],
        named[4][:120],
        web,
        evidence,
    )


def resolve_all(
    observations: Iterable[Observation],
    index: BrandIndex,
    aliases: AliasIndex | None = None,
    *,
    source: str = SOURCE,
    merchant_name: str | None = None,
) -> list[Decision]:
    grouped: dict[int, list[Observation]] = defaultdict(list)
    for obs in observations:
        grouped[obs.source_brand_id].append(obs)
    return [
        resolve_source_brand(rows, index, aliases, source=source, merchant_name=merchant_name)
        for _sid, rows in sorted(grouped.items())
    ]


# --- veritabani: gozlemler, yazma, geri alma ---------------------------------------------------

#: Her kaynak urunun EN YENI snapshot'i + teklifin ham marka adi + urunun bugunku markasi.
SELECT_OBSERVATIONS = """
SELECT l.brand_external_id, l.web_brand_external_id, o.brand_raw, o.title_raw, p.brand_id,
       l.observed_at, COALESCE(l.category_name_path[1], '')
  FROM (SELECT DISTINCT ON (s.external_id) s.*
          FROM source_product_snapshot s
         WHERE s.source = %(source)s AND s.brand_external_id IS NOT NULL
         ORDER BY s.external_id, s.observed_at DESC, s.id DESC
         LIMIT %(limit)s) l
  JOIN offer o ON o.merchant_id = %(merchant_id)s AND o.external_id = l.external_id
  LEFT JOIN product p ON p.source_offer_id = o.id AND p.source_merchant_id = %(merchant_id)s
"""

ACCESSORY_ROOTS = frozenset({"Aksesuar"})


@dataclass
class Snapshot:
    observations: list[Observation]
    observed_at: dict[int, object]


def read_observations(conn: psycopg.Connection, *, merchant_slug: str = SOURCE, limit: int = 5000):
    with conn.cursor() as cur:
        cur.execute("SELECT id, name FROM merchant WHERE slug = %s", (merchant_slug,))
        found = cur.fetchone()
        if found is None:
            raise LookupError(f"magaza yok: {merchant_slug}")
        merchant_id, merchant_name = int(found[0]), str(found[1])
        cur.execute(
            SELECT_OBSERVATIONS,
            {"source": merchant_slug, "merchant_id": merchant_id, "limit": limit},
        )
        rows = cur.fetchall()
    conn.rollback()
    observations: list[Observation] = []
    seen_at: dict[int, object] = {}
    for sid, web, raw, title, product_brand, observed_at, root in rows:
        observations.append(
            Observation(
                int(sid),
                None if web is None else int(web),
                raw,
                title,
                root in ACCESSORY_ROOTS,
                None if product_brand is None else int(product_brand),
            )
        )
        seen_at[int(sid)] = max(seen_at.get(int(sid), observed_at), observed_at)
    return Snapshot(observations, seen_at), merchant_name


@dataclass
class Report:
    decisions: list[Decision]
    statuses: Counter[str] = field(default_factory=Counter)
    bases: Counter[str] = field(default_factory=Counter)
    flags: Counter[str] = field(default_factory=Counter)
    vs_product: Counter[str] = field(default_factory=Counter)


def build_report(decisions: list[Decision]) -> Report:
    report = Report(decisions)
    for d in decisions:
        report.statuses[d.status] += 1
        report.bases[d.basis] += 1
        for flag in ("title_disagrees", "title_only_not_linked", "product_brand_differs"):
            if d.evidence.get(flag):
                report.flags[flag] += 1
        if d.evidence.get("compatibility_brands"):
            report.flags["has_compatibility_brand"] += 1
        existing = d.evidence.get("product_brand_ids")
        if d.status == LINKED:
            if not existing:
                report.vs_product["product_brand_missing"] += 1
            elif existing == [d.brand_id]:
                report.vs_product["agrees_with_product_brand"] += 1
            else:
                report.vs_product["differs_from_product_brand"] += 1
    return report


UPSERT = """
INSERT INTO source_brand AS sb
    (source, source_brand_id, web_brand_id, name_raw, name_key, brand_id, status, basis, evidence,
     resolver_version, observed_at)
VALUES (%(source)s, %(sid)s, %(web)s, %(raw)s, %(key)s, %(brand_id)s, %(status)s, %(basis)s,
        %(evidence)s::jsonb, %(version)s, %(observed_at)s)
ON CONFLICT (source, source_brand_id) DO UPDATE
   SET web_brand_id = EXCLUDED.web_brand_id, name_raw = EXCLUDED.name_raw,
       name_key = EXCLUDED.name_key, brand_id = EXCLUDED.brand_id, status = EXCLUDED.status,
       basis = EXCLUDED.basis, evidence = EXCLUDED.evidence,
       resolver_version = EXCLUDED.resolver_version, observed_at = EXCLUDED.observed_at,
       written_at = now()
 WHERE sb.basis <> 'manual'
   AND (sb.brand_id, sb.status, sb.name_key, sb.web_brand_id, sb.resolver_version)
       IS DISTINCT FROM
       (EXCLUDED.brand_id, EXCLUDED.status, EXCLUDED.name_key, EXCLUDED.web_brand_id,
        EXCLUDED.resolver_version)
"""


def apply_decisions(
    conn: psycopg.Connection,
    snapshot: Snapshot,
    decisions: list[Decision],
    *,
    source: str = SOURCE,
    allow_production: bool = False,
) -> int:
    """Yerel veritabani; uretimde YALNIZ `allow_production` ve en fazla `PRODUCTION_MAX_BRANDS`
    kimlik. Yalniz `source_brand`a yazar (`product.brand_id`/`brand` degismez). Insan (`manual`)
    satiri ezilmez; tekrar kosu degisiklik yapmaz."""
    _guard_write(conn, len(decisions), allow_production)
    written = 0
    with conn.cursor() as cur:
        for d in decisions:
            cur.execute(
                UPSERT,
                {
                    "source": source,
                    "sid": d.source_brand_id,
                    "web": d.web_brand_id,
                    "raw": d.name_raw,
                    "key": d.name_key,
                    "brand_id": d.brand_id,
                    "status": d.status,
                    "basis": d.basis,
                    "evidence": json.dumps(d.evidence, ensure_ascii=False),
                    "version": RESOLVER_VERSION,
                    "observed_at": snapshot.observed_at[d.source_brand_id],
                },
            )
            written += cur.rowcount
    return written


def _guard_write(conn: psycopg.Connection, count: int, allow_production: bool) -> None:
    if not allow_production:
        assert_local(conn)
        return
    if count > PRODUCTION_MAX_BRANDS:
        raise NotLocalError(
            f"uretimde en fazla {PRODUCTION_MAX_BRANDS} marka kimligi yazilir (istenen {count})"
        )


def undo(
    conn: psycopg.Connection,
    *,
    resolver_version: int,
    source: str = SOURCE,
    allow_production: bool = False,
) -> int:
    """Yalniz o surumun OTOMATIK satirlarini siler; insan (`manual`) satirina dokunmaz.
    Uretimde (`allow_production`) en fazla `PRODUCTION_MAX_BRANDS` satir silinebilir."""
    if not allow_production:
        assert_local(conn)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT count(*) FROM source_brand WHERE source = %s AND resolver_version = %s "
            "AND basis <> 'manual'",
            (source, resolver_version),
        )
        _guard_write(conn, int(cur.fetchone()[0]), allow_production)  # type: ignore[index]
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM source_brand WHERE source = %s AND resolver_version = %s "
            "AND basis <> 'manual'",
            (source, resolver_version),
        )
        return cur.rowcount
