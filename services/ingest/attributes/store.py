"""Ozellik normalizasyonu: veritabani katmani (karar 0293).

YAZMA kucuk ve acik adimdir: `apply` `--confirm` ve `--limit` ister (toplu geri doldurma YOKTUR);
tekrar kosu ayni sonucu verir (PK `(product_id, attribute_key, source)`); `undo` normalizer
surumune gore siler. Rapor YALNIZCA OKUR ve urun tablosuna bakmaz (snapshot'lar uzerinden olculur).
"""

from __future__ import annotations

import csv
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path

import psycopg

from attributes import normalize as norm
from attributes.vocab import MAP_VERSION, NORMALIZER_VERSION, MapRow, VocabKey, load_map, load_vocab

SOURCE = "trendyol"
DEFAULT_LIMIT = 500

SELECT_REPORT = """
SELECT DISTINCT ON (s.external_id) s.external_id, s.category_name_path, s.attributes
  FROM source_product_snapshot s
 WHERE s.source = %(source)s
 ORDER BY s.external_id, s.observed_at DESC, s.id DESC
 LIMIT %(limit)s
"""

#: Anlik goruntu SURER (urun tablosu taranmaz): her kaynak urunun EN YENI snapshot'i, sonra YALNIZ
#: kaynak teklifi o kimlik olan urun (`product.source_offer_id` -> `offer(merchant, external_id)`,
#: ikisi de benzersiz). Baska magazanin teklifi ya da "ilk teklif" yedegi KULLANILMAZ: ozellikler
#: yanlis urune baglanmaz. `s.id` ile sayfalanir; baglanamayan snapshot `product_id` NULL doner.
SELECT_APPLY = """
SELECT s.id, s.observed_at, s.category_name_path, s.attributes, p.id,
       base.attr_count, base.cat_len
  FROM source_product_snapshot s
  LEFT JOIN offer o ON o.merchant_id = %(merchant_id)s AND o.external_id = s.external_id
  LEFT JOIN product p ON p.source_offer_id = o.id AND p.source_merchant_id = %(merchant_id)s
  LEFT JOIN LATERAL (
        -- Satirlari son yazan snapshot'in buyuklugu: bundan belirgin kucuk yeni snapshot kismidir.
        SELECT jsonb_array_length(b.attributes) AS attr_count,
               cardinality(b.category_name_path) AS cat_len
          FROM source_product_snapshot b
         WHERE b.id = (SELECT max(pa.snapshot_id) FROM product_attribute pa
                        WHERE pa.product_id = p.id AND pa.source = %(source)s)) base ON TRUE
 WHERE s.id IN (
        SELECT c.id
          FROM source_product_snapshot c
         WHERE c.source = %(source)s AND c.id > %(after)s
           AND NOT EXISTS (
                SELECT 1 FROM source_product_snapshot n
                 WHERE n.source = c.source AND n.external_id = c.external_id
                   AND (n.observed_at, n.id) > (c.observed_at, c.id))
         ORDER BY c.id
         LIMIT %(limit)s)
 ORDER BY s.id
"""

#: Yeni snapshot, satirlari son yazan snapshot'in bu orani altinda ozellik tasiyorsa KISMI sayilir.
PARTIAL_RATIO = 0.5


def is_partial(
    attr_count: int,
    cat_len: int,
    base_attr_count: int | None,
    base_cat_len: int | None,
) -> bool:
    """Eksik/kismi snapshot: onceki gecerli ozellikler SILINMEZ ve UST YAZILMAZ.

    Taban yoksa (urun icin hic satir yazilmamis) kismi sayilmaz: silinecek bir sey yoktur. Ozellik
    listesi bos, onceki taban yarisindan kucuk ya da kategori yolu tabandan KISA ise kismidir.
    Gercek bir daralma insan incelemesiyle `--accept-shrink` ile kabul edilir.
    """
    if base_attr_count is None:
        return False
    if attr_count == 0 or attr_count < base_attr_count * PARTIAL_RATIO:
        return True
    return base_cat_len is not None and cat_len < base_cat_len


UPSERT_DEFINITION = """
INSERT INTO attribute_definition (key, label_tr, value_type, unit)
VALUES (%s, %s, %s, %s)
ON CONFLICT (key) DO UPDATE
   SET label_tr = EXCLUDED.label_tr, value_type = EXCLUDED.value_type, unit = EXCLUDED.unit
 WHERE (attribute_definition.label_tr, attribute_definition.value_type, attribute_definition.unit)
       IS DISTINCT FROM (EXCLUDED.label_tr, EXCLUDED.value_type, EXCLUDED.unit)
"""

UPSERT_ATTRIBUTE = """
INSERT INTO product_attribute AS pa
    (product_id, attribute_key, source, source_key_id, source_key_name, source_value,
     value_text, value_number, value_number_max, bound, unit, value_bool, value_tokens,
     value_kind, value_alternatives, map_version, normalizer_version, snapshot_id, observed_at)
VALUES (%(product_id)s, %(key)s, %(source)s, %(source_key_id)s, %(source_key_name)s,
        %(source_value)s, %(text)s, %(number)s, %(number_max)s, %(bound)s, %(unit)s, %(boolean)s,
        %(tokens)s, %(kind)s, %(alternatives)s, %(map_version)s, %(normalizer_version)s,
        %(snapshot_id)s, %(observed_at)s)
ON CONFLICT (product_id, attribute_key, source) DO UPDATE
   SET source_key_id = EXCLUDED.source_key_id, source_key_name = EXCLUDED.source_key_name,
       source_value = EXCLUDED.source_value, value_text = EXCLUDED.value_text,
       value_number = EXCLUDED.value_number, value_number_max = EXCLUDED.value_number_max,
       bound = EXCLUDED.bound, unit = EXCLUDED.unit, value_bool = EXCLUDED.value_bool,
       value_tokens = EXCLUDED.value_tokens, value_kind = EXCLUDED.value_kind,
       value_alternatives = EXCLUDED.value_alternatives, map_version = EXCLUDED.map_version,
       normalizer_version = EXCLUDED.normalizer_version, snapshot_id = EXCLUDED.snapshot_id,
       observed_at = EXCLUDED.observed_at, written_at = now()
 WHERE (pa.source_key_id, pa.source_value, pa.map_version, pa.normalizer_version)
       IS DISTINCT FROM
       (EXCLUDED.source_key_id, EXCLUDED.source_value, EXCLUDED.map_version,
        EXCLUDED.normalizer_version)
"""

DELETE_STALE = """
DELETE FROM product_attribute
 WHERE product_id = %s AND source = %s AND attribute_key <> ALL(%s)
"""

DELETE_BY_VERSION = """
DELETE FROM product_attribute
 WHERE source = %s AND normalizer_version = %s AND (%s::smallint IS NULL OR map_version = %s)
"""


@dataclass
class Report:
    products: int = 0
    attributes: int = 0
    statuses: Counter[str] = field(default_factory=Counter)
    by_key: Counter[str] = field(default_factory=Counter)  # kanonik anahtar -> yazilabilir satir
    unmapped: Counter[tuple[int, str]] = field(default_factory=Counter)
    pending: Counter[tuple[int, str, str]] = field(default_factory=Counter)  # oneri/inceleme
    problems: Counter[tuple[str, str, str, str]] = field(default_factory=Counter)

    def add(self, result: norm.Result) -> None:
        self.products += 1
        for o in result.outcomes:
            self.attributes += 1
            self.statuses[o.status] += 1
            if o.status == norm.OK and o.key:
                self.by_key[o.key] += 1
            elif o.status == norm.UNMAPPED:
                self.unmapped[(o.source_key_id, o.source_key_name)] += 1
            elif o.status in (norm.PROPOSED, norm.UNDECIDED):
                self.pending[(o.source_key_id, o.source_key_name, o.status)] += 1
            elif o.status in (
                "unparsed",
                "non_numeric",
                "unit_mismatch",
                "unit_missing",
                norm.CONFLICT,
            ):
                self.problems[(o.status, o.key or "-", o.source_key_name, o.source_value)] += 1


def build_report(
    snapshots: Iterator[tuple[str, list[str], list[dict]]],
    *,
    vocab: dict[str, VocabKey] | None = None,
    key_map: dict[int, list[MapRow]] | None = None,
    assume_proposed: bool = False,
) -> Report:
    vocab = vocab if vocab is not None else load_vocab()
    key_map = key_map if key_map is not None else load_map(SOURCE, vocab)
    report = Report()
    for _external_id, path, attributes in snapshots:
        result = norm.normalize_attributes(
            attributes, " > ".join(path), vocab, key_map, assume_proposed=assume_proposed
        )
        report.add(result)
    return report


def read_snapshots(
    conn: psycopg.Connection, *, limit: int
) -> Iterator[tuple[str, list[str], list[dict]]]:
    with conn.cursor() as cur:
        cur.execute(SELECT_REPORT, {"source": SOURCE, "limit": limit})
        for external_id, path, attributes in cur.fetchall():
            yield str(external_id), list(path or []), list(attributes or [])


def read_fixture(path: Path) -> Iterator[tuple[str, list[str], list[dict]]]:
    """Kayitli TSV (`external_id, kategori_yolu, key_id, key_name, value_name, type_id`)."""
    grouped: dict[str, tuple[list[str], list[dict]]] = {}
    with path.open(encoding="utf-8", newline="") as handle:
        for row in csv.reader(handle, delimiter="\t"):
            if not row or row[0].startswith("#"):
                continue
            external_id, category, key_id, key_name, value_name = row[:5]
            entry = grouped.setdefault(external_id, (category.split(" > "), []))
            entry[1].append({"keyId": int(key_id), "keyName": key_name, "valueName": value_name})
    for external_id, (category, attributes) in grouped.items():
        yield external_id, category, attributes


def sync_definitions(conn: psycopg.Connection, vocab: dict[str, VocabKey]) -> None:
    with conn.cursor() as cur:
        for spec in vocab.values():
            cur.execute(UPSERT_DEFINITION, (spec.key, spec.label, spec.type, spec.unit))


@dataclass
class ApplyCounts:
    snapshots: int = 0  # incelenen (urun basina en yeni) snapshot
    unbound: int = 0  # kaynak teklifi/urunu bulunamayan snapshot (yazilmaz)
    skipped_partial: int = 0  # kismi/eksik snapshot: onceki satirlara DOKUNULMAZ
    products: int = 0
    written: int = 0
    deleted_stale: int = 0
    statuses: Counter[str] = field(default_factory=Counter)


def apply_attributes(
    conn: psycopg.Connection,
    *,
    merchant_slug: str = SOURCE,
    limit: int = DEFAULT_LIMIT,
    after_id: int = 0,
    batch_size: int = 200,
    accept_shrink: bool = False,
) -> ApplyCounts:
    """En fazla `limit` snapshot (= urun) icin yazar; `after_id` snapshot kimligidir.

    Yalniz `onayli` esleme satirlari ve kategoriye uygun, birim korumasindan gecen degerler yazilir;
    once sozluk tablosu esitlenir."""
    if merchant_slug != SOURCE:
        raise ValueError(f"yalniz {SOURCE} (verilen: {merchant_slug})")
    if limit < 1:
        raise ValueError("--limit en az 1 olmali")
    vocab = load_vocab()
    key_map = load_map(SOURCE, vocab)
    counts = ApplyCounts()
    with conn.cursor() as cur:
        cur.execute("SELECT id FROM merchant WHERE slug = %s", (merchant_slug,))
        found = cur.fetchone()
        if found is None:
            raise ValueError(f"magaza yok: {merchant_slug}")
        merchant_id = int(found[0])
    sync_definitions(conn, vocab)
    after = after_id
    while counts.snapshots < limit:
        take = min(batch_size, limit - counts.snapshots)
        with conn.cursor() as cur:
            cur.execute(
                SELECT_APPLY,
                {"source": SOURCE, "after": after, "merchant_id": merchant_id, "limit": take},
            )
            rows = cur.fetchall()
        if not rows:
            break
        for snapshot_id, observed_at, path, attributes, product_id, base_n, base_c in rows:
            after = int(snapshot_id)
            counts.snapshots += 1
            if product_id is None:
                counts.unbound += 1
                continue
            if not accept_shrink and is_partial(
                len(attributes or []), len(path or []), base_n, base_c
            ):
                counts.skipped_partial += 1
                continue
            result = norm.normalize_attributes(
                list(attributes or []), " > ".join(path or []), vocab, key_map
            )
            counts.products += 1
            counts.statuses.update(result.status_counts())
            with conn.cursor() as cur:
                for item in result.rows:
                    value = item.value
                    cur.execute(
                        UPSERT_ATTRIBUTE,
                        {
                            "product_id": int(product_id),
                            "key": item.key,
                            "source": SOURCE,
                            "source_key_id": item.source_key_id,
                            "source_key_name": item.source_key_name[:80],
                            "source_value": item.source_value[:200],
                            "text": value.text,
                            "number": value.number,
                            "number_max": value.number_max,
                            "bound": value.bound,
                            "unit": value.unit,
                            "boolean": value.boolean,
                            "tokens": list(value.tokens) or None,
                            "kind": value.kind,
                            "alternatives": list(value.alternatives) or None,
                            "map_version": MAP_VERSION,
                            "normalizer_version": NORMALIZER_VERSION,
                            "snapshot_id": int(snapshot_id),
                            "observed_at": observed_at,
                        },
                    )
                    counts.written += cur.rowcount
                cur.execute(
                    DELETE_STALE, (int(product_id), SOURCE, [item.key for item in result.rows])
                )
                counts.deleted_stale += cur.rowcount
        if len(rows) < take:
            break
    return counts


def undo_attributes(
    conn: psycopg.Connection, *, normalizer_version: int, map_version: int | None = None
) -> int:
    with conn.cursor() as cur:
        cur.execute(DELETE_BY_VERSION, (SOURCE, normalizer_version, map_version, map_version))
        return cur.rowcount
