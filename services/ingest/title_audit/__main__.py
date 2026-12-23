"""Baslik turu denetimi (karar 0261).

python -m title_audit report --term laptop                 # YALNIZCA OKUR
python -m title_audit run --term laptop --confirm [--limit 2000] [--chunk 40] [--after-id N]
                          [--max-seconds S]

`run` `--confirm` olmadan calismaz; GEMINI_API_KEY gerekir; her cagri `api_usage`'a yazilir.
Ctrl+C / SIGTERM mevcut cagriyi bitirip durur; ayni komut kaldigi yerden (denetlenmemis) surer.
Uretimde once kucuk `--limit` ile deneyin; maliyet kabaca 268k baslik icin ~15 USD'dir.
"""

from __future__ import annotations

import argparse
import logging
import signal
import sys

from db.connection import connect
from title_audit import batch
from title_audit.gemini import MODEL_VERSION, ClassifyError, GeminiClassifier

_stop = False


def _on_signal(_sig: int, _frame: object) -> None:
    global _stop
    _stop = True


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="title_audit")
    sub = ap.add_subparsers(dest="cmd", required=True)
    rp = sub.add_parser("report")
    rp.add_argument("--term", required=True)
    rn = sub.add_parser("run")
    rn.add_argument("--term", required=True)
    rn.add_argument("--confirm", action="store_true")
    rn.add_argument("--limit", type=int, default=2000)
    rn.add_argument("--chunk", type=int, default=batch.DEFAULT_CHUNK)
    rn.add_argument("--after-id", type=int, default=0)
    rn.add_argument("--max-seconds", type=float, default=None)
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    if args.cmd == "report":
        with connect() as conn:
            total, done = batch.report(conn, args.term, MODEL_VERSION)
        print(f"terim={args.term!r} toplam={total} denetlenmis={done} kalan={total - done}")
        return 0

    if not args.confirm:
        print("--confirm olmadan calismaz (model cagrisi ve veritabani yazimi).", file=sys.stderr)
        return 2
    if not 1 <= args.chunk <= 100 or args.limit < 1:
        print("--chunk 1..100 ve --limit >= 1 olmali.", file=sys.stderr)
        return 2
    try:
        classifier = GeminiClassifier.from_env()
    except ClassifyError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    signal.signal(signal.SIGINT, _on_signal)
    signal.signal(signal.SIGTERM, _on_signal)
    with connect() as conn:
        stats = batch.run(
            conn,
            classifier,
            args.term,
            limit=args.limit,
            chunk=args.chunk,
            after_id=args.after_id,
            max_seconds=args.max_seconds,
            should_stop=lambda: _stop,
        )
    print(
        f"gorulen={stats.seen} yazilan={stats.written} atlanan={stats.skipped} "
        f"cagri={stats.calls} hata={stats.errors} token={stats.tokens} durma={stats.stopped}"
    )
    return 1 if stats.stopped == "errors" else 0


if __name__ == "__main__":
    raise SystemExit(main())
