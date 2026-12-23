"""Negatif eslesme kural seti toplu isleri (karar 0225).

python -m search_rules status        # YALNIZCA OKUR: etkin surum, rol sayilari, adaylar
python -m search_rules mine [--type vacuum ...] [--per-type 3000] [--top 20] [--min-support 15]
                            [--apply]              # --apply olmadan YALNIZCA OKUR (TSV stdout)
python -m search_rules roles --confirm [--batch 2000] [--max-batches N] [--after-id N]
                            [--sleep-ms MS] [--wal-target-mb 1024]

`mine` katalogdan tur basina aksesuar sozu ONERISI uretir; `--apply` yalniz
`search_rule_candidate`'e
yazar (yonetim panelinde insan kabul edene kadar arama degismez). `roles` etkin (yayinlanmis) kural
setinin desenleriyle `product_search_role`'u doldurur; `--confirm` olmadan calismaz, ayni anda tek
kosu
(danisma kilidi), WAL geri basincina uyar (karar 0134), Ctrl+C / SIGTERM mevcut partiyi bitirip
durur;
kaldigi yerden `--after-id` ile surer. Etkin surum yoksa hicbir sey yazmaz (`no_input`).
Model ve ucretli cagri yoktur.
"""

from __future__ import annotations

import argparse
import logging
import signal
import sys
import time

from db import job_run, wal_pressure
from db.connection import connect
from search_rules import run as run_mod
from search_rules.roles import CompiledSetError, role_set

_stop = False


def _request_stop(_signum: int, _frame: object) -> None:
    global _stop
    _stop = True
    print("\ndurdurma istendi: mevcut parti bitince cikilacak", file=sys.stderr)


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m search_rules")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("status")
    mine = sub.add_parser("mine")
    mine.add_argument("--type", action="append", dest="types")
    mine.add_argument("--per-type", type=int, default=3000)
    mine.add_argument("--top", type=int, default=20)
    mine.add_argument("--min-support", type=int, default=15)
    mine.add_argument("--apply", action="store_true")
    roles = sub.add_parser("roles")
    roles.add_argument("--confirm", action="store_true")
    roles.add_argument("--batch", type=int, default=2000)
    roles.add_argument("--max-batches", type=int)
    roles.add_argument("--after-id", type=int, default=0)
    roles.add_argument("--sleep-ms", type=int, default=0)
    roles.add_argument("--wal-target-mb", type=int, default=1024)
    return parser


def _status() -> int:
    with connect() as conn:
        active = run_mod.load_active(conn)
        print(f"etkin surum: {active[0] if active else 'yok (arama yerlesik seti kullanir)'}")
        for row in conn.execute(
            "SELECT role, rule_set_version, count(*) FROM product_search_role"
            " GROUP BY 1, 2 ORDER BY 1, 2"
        ).fetchall():
            print(f"rol {row[0]} surum {row[1]}: {row[2]}")
        for row in conn.execute(
            "SELECT status, count(*) FROM search_rule_candidate GROUP BY 1 ORDER BY 1"
        ).fetchall():
            print(f"aday {row[0]}: {row[1]}")
    return 0


def _mine(args: argparse.Namespace) -> int:
    with job_run.track("search_rules_mine", outcomes=True) as run, connect() as conn:
        active = run_mod.load_active(conn)
        if active is None:
            print("etkin kural seti yok; once yonetim panelinden yayinlayin", file=sys.stderr)
            return run.set_outcome("no_input", "no_active_rule_set")
        candidates = run_mod.run_mine(
            conn,
            active[1],
            per_type=max(100, min(args.per_type, 20_000)),
            top=max(1, min(args.top, 100)),
            min_support=max(3, args.min_support),
            only_types=args.types,
        )
        print("type_id\tlang\tsurface\tscore\tsupport\tlift\tprice_ratio")
        for c in candidates:
            s = c.stats
            print(
                f"{c.type_id}\t{c.lang}\t{c.surface}\t{c.score}\t{s['support']}\t{s['lift']}\t{s['price_ratio']}"
            )
        run.detail.update({"rule_set_version": active[0], "candidates": len(candidates)})
        if args.apply:
            run.detail.update(run_mod.write_candidates(conn, candidates))
        return run.set_outcome("completed" if candidates else "no_input")


def _roles(args: argparse.Namespace) -> int:
    if not args.confirm:
        print("roles yazma isidir: --confirm gerekir", file=sys.stderr)
        return 2
    signal.signal(signal.SIGINT, _request_stop)
    signal.signal(signal.SIGTERM, _request_stop)
    with job_run.track("search_rules_roles", outcomes=True) as run, connect() as conn:
        conn.autocommit = True
        if not run_mod.try_lock(conn, run_mod.ROLE_LOCK):
            return run.set_outcome("skipped_locked", "role_job_running")
        try:
            active = run_mod.load_active(conn)
            if active is None:
                return run.set_outcome("no_input", "no_active_rule_set")
            try:
                roles = role_set(active[0], active[1])
            except CompiledSetError:
                return run.set_outcome("failed", "compiled_set_unreadable")
            target = max(64, args.wal_target_mb) * wal_pressure.MIB
            governor = wal_pressure.WalGovernor.for_connection(
                conn,
                wal_pressure.WalPolicy(
                    target_bytes=target, pause_bytes=target * 3 // 2, resume_bytes=target // 2
                ),
                should_stop=lambda: _stop,
            )

            def before_batch() -> bool:
                if args.sleep_ms > 0:
                    time.sleep(args.sleep_ms / 1000)
                return governor.before_batch()

            stats = run_mod.run_roles(
                conn,
                roles,
                batch=max(100, min(args.batch, 10_000)),
                max_batches=args.max_batches,
                after_id=max(0, args.after_id),
                should_stop=lambda: _stop,
                before_batch=before_batch,
            )
            run.detail.update({"rule_set_version": roles.version, **stats.as_detail()})
            run.detail.update(governor.stats.as_detail())
            print(
                f"tarandi {stats.scanned}, rol {stats.with_role}, yazildi {stats.written}, "
                f"silindi {stats.removed}; surdurmek icin --after-id {stats.last_id}"
            )
            if governor.stopped_reason:
                return run.set_outcome("partial", "wal_backpressure")
            if _stop:
                return run.set_outcome("partial", "stopped")
            return run.set_outcome("completed" if stats.scanned else "no_input")
        finally:
            run_mod.unlock(conn, run_mod.ROLE_LOCK)


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    args = _parser().parse_args(argv)
    if args.command == "status":
        return _status()
    if args.command == "mine":
        return _mine(args)
    return _roles(args)


if __name__ == "__main__":
    sys.exit(main())
