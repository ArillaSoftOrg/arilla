"""Urun ozellik normalizasyonu (karar 0293).

python -m attributes report [--limit 5000] [--assume-proposed] [--top 30] [--file ornek.tsv]
                            # YALNIZCA OKUR: kapsam, esleme bekleyenler, sorunlu degerler
python -m attributes apply  --confirm [--merchant trendyol] [--limit 500] [--after-id SNAPSHOT_ID]
                            # kucuk ve acik yazma; toplu geri doldurma yoktur
python -m attributes undo   --confirm --normalizer-version N [--map-version M]
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from attributes import store
from attributes.vocab import MAP_VERSION, NORMALIZER_VERSION
from db.connection import connect


def _print_report(report: store.Report, top: int) -> None:
    print(
        f"urun {report.products}; ham ozellik satiri {report.attributes}; "
        f"normalizer {NORMALIZER_VERSION}, esleme {MAP_VERSION}"
    )
    total = report.attributes or 1
    for status, n in report.statuses.most_common():
        print(f"  {n:>7}  %{100 * n / total:5.1f}  {status}")
    print("kanonik anahtar (yazilabilir satir):")
    for key, n in report.by_key.most_common(top):
        print(f"  {n:>7}  {key}")
    print("INSAN KARARI BEKLEYEN kaynak anahtarlar (oneri / inceleme):")
    for (key_id, name, status), n in report.pending.most_common(top):
        print(f"  {n:>7}  {status:<10} {key_id} {name}")
    print("ESLEMESI OLMAYAN kaynak anahtarlar (en cok satir):")
    for (key_id, name), n in report.unmapped.most_common(top):
        print(f"  {n:>7}  {key_id} {name}")
    if report.problems:
        print("SORUNLU degerler (cozulemedi / birim uymadi / celiski):")
        for (status, key, name, value), n in report.problems.most_common(top):
            print(f"  {n:>7}  {status:<13} {key:<20} {name} = {value}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="attributes", description="Ozellik normalizasyonu")
    sub = parser.add_subparsers(dest="command", required=True)
    p_report = sub.add_parser("report", help="YALNIZCA OKUR")
    p_report.add_argument("--limit", type=int, default=5000)
    p_report.add_argument("--top", type=int, default=30)
    p_report.add_argument("--assume-proposed", action="store_true")
    p_report.add_argument("--file", type=Path, default=None, help="kayitli TSV (veritabani yok)")
    p_apply = sub.add_parser("apply", help="kucuk ve acik yazma")
    p_apply.add_argument("--confirm", action="store_true")
    p_apply.add_argument(
        "--accept-shrink",
        action="store_true",
        help="kismi sayilan (belirgin kuculmus) snapshot'i insan incelemesiyle kabul et",
    )
    p_apply.add_argument("--merchant", default=store.SOURCE)
    p_apply.add_argument("--limit", type=int, default=store.DEFAULT_LIMIT)
    p_apply.add_argument("--after-id", type=int, default=0, help="snapshot kimligi")
    p_undo = sub.add_parser("undo", help="normalizer surumune gore siler")
    p_undo.add_argument("--confirm", action="store_true")
    p_undo.add_argument("--normalizer-version", type=int, required=True)
    p_undo.add_argument("--map-version", type=int, default=None)
    args = parser.parse_args(argv)

    if args.command == "report":
        if args.file is not None:
            report = store.build_report(
                store.read_fixture(args.file), assume_proposed=args.assume_proposed
            )
        else:
            with connect() as conn:
                report = store.build_report(
                    store.read_snapshots(conn, limit=args.limit),
                    assume_proposed=args.assume_proposed,
                )
        _print_report(report, args.top)
        return 0
    if not args.confirm:
        print("--confirm olmadan yazilmaz", file=sys.stderr)
        return 2
    if args.command == "apply":
        with connect() as conn:
            counts = store.apply_attributes(
                conn,
                merchant_slug=args.merchant,
                limit=args.limit,
                after_id=args.after_id,
                accept_shrink=args.accept_shrink,
            )
        print(
            f"snapshot {counts.snapshots} (baglanamayan {counts.unbound}, "
            f"kismi {counts.skipped_partial}); "
            f"urun {counts.products}; "
            f"yazilan/guncellenen {counts.written}; "
            f"bayat silinen {counts.deleted_stale}; durumlar {dict(counts.statuses)}"
        )
        return 0
    with connect() as conn:
        deleted = store.undo_attributes(
            conn, normalizer_version=args.normalizer_version, map_version=args.map_version
        )
    print(f"silinen satir {deleted}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
