"""Urun aciklamasi normalizasyonu: okuma, rapor, yazma, geri alma (karar 0301).

python -m descriptions.run report [--limit 5000] [--file ornek.jsonl] [--show 6]  # YALNIZCA OKUR
python -m descriptions.run apply --confirm --local-only                           # yalniz yerel
python -m descriptions.run undo  --confirm --local-only --normalizer-version N

Ham aciklama (snapshot) DEGISMEZ. Uretime yazim bu surumde YOKTUR (yalniz yerel).
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path

import psycopg

from attributes.vocab import load_map, load_vocab
from classify.brand_link import assert_local
from db.connection import connect
from descriptions import normalize as dn
from resolve.model_identity import attribute_values

SOURCE = "trendyol"
_SUM_KEYS = (
    "raw_chars",
    "chars",
    "raw_tokens",
    "tokens",
    "removed_duplicate",
    "removed_store_ad",
)

SELECT_SNAPSHOTS = """
SELECT DISTINCT ON (s.external_id) s.id, s.external_id, o.title_raw, s.category_name_path,
       s.attributes, s.description_text, s.observed_at, o.id, p.id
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
class Item:
    external_id: str
    title: str
    raw: str | None
    snapshot_id: int | None = None
    observed_at: object | None = None
    attributes: dict = field(default_factory=dict)
    bound: bool | None = None


def _attrs(data: Iterable[dict], path: Iterable[str], vocab, key_map) -> dict:
    return attribute_values(list(data), " > ".join(path), vocab, key_map)


def read_fixture(path: Path) -> list[Item]:
    vocab = load_vocab()
    key_map = load_map(SOURCE, vocab)
    out = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        r = json.loads(line)
        out.append(
            Item(
                str(r["external_id"]),
                r.get("title") or "",
                r.get("description_text"),
                r.get("snapshot_id"),
                r.get("observed_at"),
                _attrs(r.get("attributes") or [], r.get("category_path") or [], vocab, key_map)
                if r.get("attributes")
                else {},
            )
        )
    return out


def read_db(conn: psycopg.Connection, *, limit: int = 5000) -> list[Item]:
    vocab = load_vocab()
    key_map = load_map(SOURCE, vocab)
    with conn.cursor() as cur:
        cur.execute(SELECT_SNAPSHOTS, {"source": SOURCE, "limit": limit})
        rows = cur.fetchall()
    conn.rollback()
    return [
        Item(
            str(ext),
            title or "",
            desc,
            int(sid),
            observed,
            _attrs(attrs or [], path or [], vocab, key_map),
            offer_id is not None and product_id is not None,
        )
        for sid, ext, title, path, attrs, desc, observed, offer_id, product_id in rows
    ]


def normalize_item(item: Item) -> dn.NormalizedDescription:
    desc = dn.normalize_description(item.raw)
    desc.consistency = dn.check_consistency(desc, item.title, item.attributes)
    if desc.consistency.get("status") == "conflict":
        desc.flags.append("conflicts_with_attributes")
    return desc


@dataclass
class Report:
    items: list[Item]
    results: list[dn.NormalizedDescription]
    totals: Counter[str] = field(default_factory=Counter)
    coverage: Counter[str] = field(default_factory=Counter)
    languages: Counter[str] = field(default_factory=Counter)
    consistency: Counter[str] = field(default_factory=Counter)
    flags: Counter[str] = field(default_factory=Counter)


def build_report(items: list[Item]) -> Report:
    results = [normalize_item(i) for i in items]
    report = Report(items, results)
    for r in results:
        report.languages[r.language] += 1
        report.consistency[r.consistency.get("status", "unverified")] += 1
        report.flags.update(r.flags)
        if r.status == "empty":
            report.totals["empty"] += 1
            continue
        report.totals["described"] += 1
        m = r.metrics
        for key in (
            "raw_chars",
            "chars",
            "raw_tokens",
            "tokens",
            "removed_duplicate",
            "removed_store_ad",
        ):
            report.totals[key] += m[key]
        report.totals["facts_raw"] += sum(len(v) for v in r.facts_raw.values())
        report.totals["facts_lost"] += sum(len(v) for v in r.lost_facts.values())
        report.coverage.update(k for k, v in r.coverage.items() if v)
    return report


def _print(report: Report, show: int) -> None:
    t = report.totals
    n = len(report.items)
    print(
        f"kaynak urun {n}; aciklamali {t['described']}; bos {t['empty']}; "
        f"surum {dn.NORMALIZER_VERSION}"
    )
    if t["described"]:
        print(
            f"karakter {t['raw_chars']} -> {t['chars']} "
            f"(azalma %{100 * (1 - t['chars'] / max(t['raw_chars'], 1)):.1f}); "
            f"token {t['raw_tokens']} -> {t['tokens']}"
        )
        print(
            f"ayiklanan: tekrar {t['removed_duplicate']} blok, "
            f"magaza reklami {t['removed_store_ad']} blok"
        )
        kept = t["facts_raw"] - t["facts_lost"]
        print(
            f"olgu (sayi+birim/olumsuzluk/uyumluluk/paket/malzeme): "
            f"{kept}/{t['facts_raw']} korundu, kayip {t['facts_lost']}"
        )
    print(
        "kapsam (aciklamali urunlerde):", {k: report.coverage[k] for k in sorted(report.coverage)}
    )
    print("dil:", dict(report.languages))
    print("baslik/ozellik tutarliligi:", dict(report.consistency))
    print("bayraklar:", dict(report.flags))
    shown = 0
    for item, r in zip(report.items, report.results, strict=True):
        if r.status == "empty" or shown >= show:
            continue
        shown += 1
        raw = " ".join((item.raw or "").split())
        clean = " ".join(r.text.split())
        print(
            f"---{item.external_id} [{r.language}] "
            f"{r.metrics['raw_chars']}->{r.metrics['chars']} karakter"
        )
        print("  ham   :", raw[:160])
        print("  temiz :", clean[:160])


UPSERT = """
INSERT INTO source_product_description AS t
    (source, external_id, snapshot_id, status, raw_hash, raw_chars, language, normalized_text,
     blocks, removed, facts, metrics, coverage, flags, consistency, normalizer_version, observed_at)
VALUES (%(source)s, %(external_id)s, %(snapshot_id)s, %(status)s, %(raw_hash)s, %(raw_chars)s,
        %(language)s, %(text)s, %(blocks)s::jsonb, %(removed)s::jsonb, %(facts)s::jsonb,
        %(metrics)s::jsonb, %(coverage)s::jsonb, %(flags)s, %(consistency)s::jsonb, %(version)s,
        COALESCE(%(observed_at)s::timestamptz, now()))
ON CONFLICT (source, external_id) DO UPDATE
   SET snapshot_id = EXCLUDED.snapshot_id, status = EXCLUDED.status, raw_hash = EXCLUDED.raw_hash,
       raw_chars = EXCLUDED.raw_chars, language = EXCLUDED.language,
       normalized_text = EXCLUDED.normalized_text, blocks = EXCLUDED.blocks,
       removed = EXCLUDED.removed, facts = EXCLUDED.facts, metrics = EXCLUDED.metrics,
       coverage = EXCLUDED.coverage, flags = EXCLUDED.flags, consistency = EXCLUDED.consistency,
       normalizer_version = EXCLUDED.normalizer_version, observed_at = EXCLUDED.observed_at,
       written_at = now()
 WHERE (t.raw_hash, t.normalizer_version, t.status, t.consistency, t.flags)
       IS DISTINCT FROM
       (EXCLUDED.raw_hash, EXCLUDED.normalizer_version, EXCLUDED.status, EXCLUDED.consistency,
        EXCLUDED.flags)
"""

SELECT_EXISTING = """
SELECT status, raw_chars FROM source_product_description WHERE source = %s AND external_id = %s
"""

#: Yeni ham aciklama, onceki gecerli olanin bu oraninin altindaysa KISMI sayilir.
PARTIAL_RATIO = 0.5


def is_partial(existing: tuple | None, new: dn.NormalizedDescription) -> str | None:
    """Bos ya da belirgin kuculmus yeni aciklama onceki gecerli aciklamayi silmez/ezmez."""
    if existing is None:
        return None
    status, raw_chars = existing
    if status == "normalized" and new.status == "empty":
        return "empty_over_valid"
    if status == "normalized" and new.raw_chars < raw_chars * PARTIAL_RATIO:
        return "shrunk_over_valid"
    return None


@dataclass
class ApplyCounts:
    items: int = 0
    written: int = 0
    skipped_unbound: int = 0
    skipped_partial: int = 0
    reasons: Counter[str] = field(default_factory=Counter)


def _dump(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True)


def apply_items(
    conn: psycopg.Connection, items: list[Item], *, accept_shrink: bool = False
) -> ApplyCounts:
    """YALNIZ yerel veritabani. Baglanamayan ve onceki gecerli aciklamaya gore bos/kismi olan
    atlanir. Ham aciklama (snapshot) degismez; tekrar kosu ayni sonucu verir."""
    assert_local(conn)
    counts = ApplyCounts(items=len(items))
    with conn.cursor() as cur:
        for item in items:
            if item.bound is False:
                counts.skipped_unbound += 1
                continue
            desc = normalize_item(item)
            cur.execute(SELECT_EXISTING, (SOURCE, item.external_id))
            reason = None if accept_shrink else is_partial(cur.fetchone(), desc)
            if reason:
                counts.skipped_partial += 1
                counts.reasons[reason] += 1
                continue
            cur.execute(
                UPSERT,
                {
                    "source": SOURCE,
                    "external_id": item.external_id,
                    "snapshot_id": item.snapshot_id,
                    "status": desc.status,
                    "raw_hash": desc.raw_hash,
                    "raw_chars": desc.raw_chars,
                    "language": desc.language,
                    "text": desc.text,
                    "blocks": _dump(desc.blocks),
                    "removed": _dump(desc.removed),
                    "facts": _dump(
                        {"raw": desc.facts_raw, "kept": desc.facts_kept, "lost": desc.lost_facts}
                    ),
                    "metrics": _dump(desc.metrics),
                    "coverage": _dump(desc.coverage),
                    "flags": desc.flags,
                    "consistency": _dump(desc.consistency),
                    "version": desc.normalizer_version,
                    "observed_at": item.observed_at,
                },
            )
            counts.written += cur.rowcount
    return counts


def undo(conn: psycopg.Connection, *, normalizer_version: int, source: str = SOURCE) -> int:
    assert_local(conn)
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM source_product_description WHERE source = %s AND normalizer_version = %s",
            (source, normalizer_version),
        )
        return cur.rowcount


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="descriptions.run")
    parser.add_argument("action", choices=["report", "apply", "undo"])
    parser.add_argument("--limit", type=int, default=5000)
    parser.add_argument("--show", type=int, default=6)
    parser.add_argument("--file", type=Path, default=None)
    parser.add_argument("--confirm", action="store_true")
    parser.add_argument("--local-only", action="store_true")
    parser.add_argument("--normalizer-version", type=int, default=None)
    parser.add_argument("--accept-shrink", action="store_true")
    args = parser.parse_args(argv)
    if args.action != "report" and not (args.confirm and args.local_only):
        print("yazmak icin --confirm ve --local-only birlikte gerekli", file=sys.stderr)
        return 2
    if args.action == "report" and args.file is not None:
        _print(build_report(read_fixture(args.file)), args.show)
        return 0
    with connect() as conn:
        if args.action == "undo":
            if args.normalizer_version is None:
                print("--normalizer-version gerekli", file=sys.stderr)
                return 2
            print(f"silinen satir {undo(conn, normalizer_version=args.normalizer_version)}")
            return 0
        items = read_db(conn, limit=args.limit)
        if args.action == "apply":
            c = apply_items(conn, items, accept_shrink=args.accept_shrink)
            print(
                f"YAZILDI: {c.written} / {c.items} (baglanamayan {c.skipped_unbound}, "
                f"kismi {c.skipped_partial})"
            )
        _print(build_report(items), args.show)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
