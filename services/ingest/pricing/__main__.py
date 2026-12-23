"""Fiyat dogrulama ve kur komutlari (karar 0113)."""

from __future__ import annotations

import argparse
import os
import sys
from datetime import UTC, datetime, timedelta

from db import job_run
from db.connection import connect
from feeds.logs import configure as configure_logging
from pricing import fx, fx_live
from pricing.providers import default_providers
from pricing.worker import enqueue_stale, process


def _fx(_args: argparse.Namespace) -> int:
    with job_run.track("fx_rates") as run, connect() as conn:
        try:
            rates = fx.fetch_tcmb()
        except fx.FxUnavailable as error:
            run.status = "failed"
            run.error_summary = str(error)
            print(f"kur alinamadi: {error}", file=sys.stderr)
            return 1
        stored = fx.store(conn, rates)
        conn.commit()
        run.detail["effective_date"] = rates[0].effective_date.isoformat()
        run.detail["rates"] = stored
        usd = next((r for r in rates if r.base == "USD" and r.kind == "forex_selling"), None)
        print(
            f"TCMB {rates[0].effective_date} ({rates[0].bulletin}): {stored} kur"
            + (f", USD satis {usd.rate}" if usd else "")
        )
    return 0


def _fx_live(args: argparse.Namespace) -> int:
    """Canli kur (karar 0255). Satir yazar; aramanin okumasi core'da ayri bayrakla acilir."""
    now = datetime.now(UTC)
    bases = [
        b.strip().upper() for b in os.environ.get("FX_LIVE_BASES", "USD").split(",") if b.strip()
    ]
    symbols = ["TRY"]
    with job_run.track("fx_live") as run, connect() as conn:
        if not args.force and fx_live.should_skip_weekend(now):
            run.detail["skipped"] = "market_closed"
            print("canli kur: piyasa kapali, istek atlandi")
            return 0
        key = fx_live.api_key()
        if key is None:
            run.status = "failed"
            run.error_summary = "live_no_key"
            print("canli kur alinamadi: live_no_key", file=sys.stderr)
            return 1
        stored = 0
        rejected: list[fx_live.Rejection] = []
        failures: list[str] = []
        for base in bases:
            try:
                payload = fx_live.fetch_latest(base, symbols, key)
                accepted, bad = fx_live.parse_latest(payload, base, symbols, now)
            except fx_live.FxLiveUnavailable as error:
                failures.append(str(error))
                continue
            rejected.extend(bad)
            refs = fx_live.load_references(conn, [(r.base, r.quote) for r in accepted], now)
            accepted, off = fx_live.apply_references(accepted, refs)
            rejected.extend(off)
            stored += fx_live.store(conn, accepted)
            conn.commit()
        run.detail["stored"] = stored
        run.detail["rejected"] = len(rejected)
        if rejected:
            run.detail["reasons"] = ",".join(sorted({r.reason for r in rejected}))
        if failures and not stored:
            run.status = "failed"
            run.error_summary = ",".join(sorted(set(failures)))[:200]
            print(f"canli kur alinamadi: {run.error_summary}", file=sys.stderr)
            return 1
        if rejected or failures:
            run.status = "partial"
        print(f"canli kur: {stored} yeni satir, {len(rejected)} reddedildi")
    return 0


def _enqueue(args: argparse.Namespace) -> int:
    with connect() as conn:
        added = enqueue_stale(
            conn,
            merchant=args.merchant,
            limit=args.limit,
            older_than=timedelta(hours=args.older_than_hours),
        )
        conn.commit()
    print(f"{added} dogrulama istegi eklendi")
    return 0


def _verify(args: argparse.Namespace) -> int:
    with job_run.track("price_verify") as run, connect() as conn:
        report = process(conn, default_providers(), limit=args.limit)
        run.detail.update(report.__dict__)
    print(f"dogrulama: {report.__dict__}")
    return 0


def main(argv: list[str] | None = None) -> int:
    configure_logging()
    parser = argparse.ArgumentParser(prog="python -m pricing")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("fx").set_defaults(func=_fx)
    live = sub.add_parser("fx-live")
    live.add_argument("--force", action="store_true", help="piyasa kapali olsa da cagir")
    live.set_defaults(func=_fx_live)
    p = sub.add_parser("enqueue")
    p.add_argument("--merchant")
    p.add_argument("--limit", type=int, default=200)
    p.add_argument("--older-than-hours", type=float, default=24.0)
    p.set_defaults(func=_enqueue)
    p = sub.add_parser("verify")
    p.add_argument("--limit", type=int, default=50)
    p.set_defaults(func=_verify)
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
