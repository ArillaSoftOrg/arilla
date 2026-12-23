"""Besleme komutlari. Kimlik bilgisi ve indirme adresi YAZDIRILMAZ.

python -m feeds discover [--network admitad]
python -m feeds list
python -m feeds bind --feed ID --merchant SLUG [--activate | --pause]
python -m feeds sync --feed ID [--max-records N] [--force] [--file PATH]
python -m feeds sync-due
python -m feeds daily --merchant SLUG
python -m feeds freshness --merchant SLUG
python -m feeds unverified-refresh [--dry-run]   (karar 0227: dogrulanamayan fiyat on hesaplamasi)
python -m feeds quarantine [--feed ID]         (salt okunur: karantinadaki dusus surumleri)
python -m feeds approve-drop --feed ID --snapshot ID --by AD --reason METIN [--ttl-days N]
                             [--level] --confirm
python -m feeds hb-merge --run ID [--allow-open]
python -m feeds collect-merge --run ID [--allow-open]  (kaynak kosudan: hepsiburada, trendyol)
python -m feeds auto-import [--dry-run]   (karar 0228: kapanan kosu -> katalog -> vektor)
"""

from __future__ import annotations

import argparse
import logging
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

import feeds.admitad  # noqa: F401  (agi kaydeder)
from db import job_run, wal_pressure
from db.connection import connect, env
from feeds import approvals, daily, discovery, freshness, runner, unverified
from feeds.logs import configure as configure_logging
from feeds.network import build, registered
from feeds.profiles import MERCHANT_PROFILES
from feeds.sync import FeedSync, SyncAborted, load_feed
from platforms import registry

logger = logging.getLogger("feeds")


def _discover(args: argparse.Namespace) -> int:
    names = [args.network] if args.network else registered()
    with job_run.track("feed_discover") as run, connect() as conn:
        for name in names:
            report = discovery.discover(conn, build(name))
            conn.commit()
            run.detail[f"{name}_seen"] = report.seen
            run.detail[f"{name}_new"] = len(report.new)
            run.detail[f"{name}_gone"] = report.gone
            print(f"{name}: {report.seen} besleme, {len(report.new)} yeni, {report.gone} kayboldu")
            for external_id in report.new:
                print(f"  yeni: {external_id}")
    return 0


def _list(_args: argparse.Namespace) -> int:
    with connect() as conn, conn.cursor() as cur:
        cur.execute(
            """SELECT f.id, f.network, f.external_id, f.status, coalesce(m.slug, '-'),
                      f.currency, f.name, f.last_success_at, f.last_error_code
                 FROM feed_source f LEFT JOIN merchant m ON m.id = f.merchant_id
                ORDER BY f.network, f.id"""
        )
        for row in cur.fetchall():
            fid, net, ext, status, merchant, cur_, name, ok_at, err = row
            last = ok_at.isoformat(timespec="minutes") if ok_at else "-"
            print(
                f"{fid:>5} {net}:{ext:<16} {status:<10} {merchant:<16} {cur_ or '-':<4} "
                f"son={last} hata={err or '-'} | {name or ''}"
            )
    return 0


def _bind(args: argparse.Namespace) -> int:
    with connect() as conn, conn.cursor() as cur:
        cur.execute("SELECT id, is_active FROM merchant WHERE slug = %s", (args.merchant,))
        row = cur.fetchone()
        if row is None:
            print(f"merchant yok: {args.merchant}", file=sys.stderr)
            return 2
        merchant_id = row[0]
        feed_id = _feed_id(conn, args.feed)
        cur.execute("SELECT id FROM feed_source WHERE id = %s", (feed_id,))
        feed = cur.fetchone()
        if feed is None:
            print(f"besleme yok: {args.feed}", file=sys.stderr)
            return 2
        status = "active" if args.activate else ("paused" if args.pause else None)
        # Karar 0114: uzun suredir guncellenmeyen besleme (or. Alibaba, 2022) etkinlestirilmez.
        if status == "active" and not args.allow_stale:
            cur.execute(
                "SELECT source_updated_at < now() - interval '30 days'"
                " FROM feed_source WHERE id = %s",
                (feed_id,),
            )
            stale = cur.fetchone()
            if stale and stale[0]:
                print(
                    "besleme 30 gundur guncellenmiyor; etkinlestirilmedi (--allow-stale)",
                    file=sys.stderr,
                )
                return 2
        cur.execute(
            """UPDATE feed_source SET merchant_id = %s, status = COALESCE(%s, status),
                      updated_at = now() WHERE id = %s""",
            (merchant_id, status, feed_id),
        )
        conn.commit()
    print(f"besleme {args.feed} -> {args.merchant} ({status or 'durum degismedi'})")
    return 0


def _feed_id(conn, value: str) -> int | None:  # type: ignore[no-untyped-def]
    """'105' ya da 'admitad:6115:14267' -> feed_source.id."""
    if value.isdigit():
        return int(value)
    network, _, external = value.partition(":")
    row = conn.execute(
        "SELECT id FROM feed_source WHERE network = %s AND external_id = %s", (network, external)
    ).fetchone()
    return int(row[0]) if row else None


def _ensure_merchant(args: argparse.Namespace) -> int:
    """Dogrulanmis profil icin merchant kaydi; VARSA DOKUNULMAZ (idempotent)."""
    profile = MERCHANT_PROFILES.get(args.profile)
    if profile is None:
        print(f"profil yok: {args.profile}", file=sys.stderr)
        return 2
    with connect() as conn, conn.cursor() as cur:
        cur.execute(
            """INSERT INTO merchant (slug, name, domain, source_type, affiliate_network,
                                     affiliate_status, deeplink_template, is_active)
               VALUES (%(slug)s, %(name)s, %(domain)s, %(source_type)s, %(affiliate_network)s,
                       %(affiliate_status)s, %(deeplink_template)s, TRUE)
               ON CONFLICT (slug) DO NOTHING
               RETURNING id""",
            profile,
        )
        created = cur.fetchone() is not None
        conn.commit()
    print(
        f"merchant {profile['slug']}: {'olusturuldu' if created else 'zaten var, degistirilmedi'}"
    )
    return 0


def _sync_one(conn, feed_id: int, args: argparse.Namespace, prefetched=None) -> int:  # type: ignore[no-untyped-def]
    feed = load_feed(conn, feed_id)
    conn.rollback()
    network = None if args.file else build(feed.network)
    sync = FeedSync(
        conn,
        feed_id,
        network=network,
        source_path=Path(args.file) if args.file else None,
        max_records=args.max_records,
        prefetched=prefetched,
    )
    report = sync.run(force=args.force or bool(args.file))
    print(f"besleme {feed_id}: {report.status} {report.detail()}")
    return 0 if report.status in ("success", "duplicate", "skipped") else 1


def _sync(args: argparse.Namespace) -> int:
    with job_run.track("feed_sync") as run, connect() as conn:
        try:
            feed_id = _feed_id(conn, args.feed)
            conn.rollback()
            if feed_id is None:
                print(f"besleme yok: {args.feed}", file=sys.stderr)
                return 2
            code = _sync_one(conn, feed_id, args)
        except SyncAborted as error:
            run.status = "failed"
            run.error_summary = error.code
            print(f"durdu: {error.code} {error.detail}", file=sys.stderr)
            return 2
        if code:
            run.status = "partial"
        return code


def _sync_due(args: argparse.Namespace) -> int:
    """Etkin beslemeler. Indirmeler PARALEL (en fazla `--parallel-downloads`), isleme SIRAYLA:
    bir besleme islenirken digerleri iner. Her indirme bos diskin payina sinirlidir."""
    with job_run.track("feed_sync") as run, connect() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM feed_source WHERE status = 'active' ORDER BY id")
            ids = [int(r[0]) for r in cur.fetchall()]
        conn.commit()
        feeds = [load_feed(conn, feed_id) for feed_id in ids]
        conn.rollback()
        outcomes = runner.sync_feeds(
            conn,
            feeds,
            parallel=args.parallel_downloads,
            max_records=args.max_records,
            force=args.force,
            on_outcome=_print_outcome,
        )
        failures = sum(1 for o in outcomes if not o.ok)
        run.detail["feeds"] = len(ids)
        run.detail["downloaded_parallel"] = sum(1 for f in feeds if runner.is_due(f, args.force))
        run.detail["failures"] = failures
        if failures:
            run.status = "partial"
    return 1 if failures else 0


def _print_outcome(outcome: runner.FeedOutcome) -> None:
    if outcome.report is not None:
        print(f"besleme {outcome.feed_id}: {outcome.report.status} {outcome.report.detail()}")
    else:
        print(f"besleme {outcome.feed_id}: {outcome.error_code}")


def _daily(args: argparse.Namespace) -> int:
    """Gunluk tazeleme (karar 0145): kesif -> senkronizasyon -> tazelik. Zamanlayici cagirir."""
    opts = daily.DailyOptions(
        merchant=args.merchant,
        parallel_downloads=max(1, min(args.parallel_downloads, runner.MAX_PARALLEL_DOWNLOADS)),
        retries=max(0, min(args.retries, 5)),
        retry_wait_seconds=max(0.0, args.retry_wait_seconds),
        max_source_age=timedelta(hours=args.max_source_age_hours),
        discover=not args.skip_discovery,
        budget=timedelta(hours=max(0.0, args.budget_hours)),
        # Karar 0188: yedek penceresinden 90 dk once yeni besleme baslamaz
        # (gece kosusu yedege tasmaz).
        backup_margin=None
        if args.ignore_backup_window
        else timedelta(minutes=max(0.0, args.backup_margin_minutes)),
        # Kaynagin onayli TRY disi para birimi kayit defterinden (AliExpress: USD).
        fx_base=registry.foreign_currency(args.merchant) or daily.DailyOptions.fx_base,
    )
    with job_run.track("feed_daily") as run, connect() as conn:
        result = daily.run_daily(conn, opts)
        run.status = result.status
        run.detail.update(result.detail)
        run.error_summary = result.error_summary
    print(f"gunluk {args.merchant}: {result.status} {result.detail}")
    if result.error_summary:
        print(f"sorunlar: {result.error_summary}", file=sys.stderr)
    if result.detail.get("skipped") != "already_running":
        # Karar 0227: dogrulanamayan fiyat kumesi gunluk tazelemenin ardindan guncellenir. Kendi
        # `job_run` kaydi vardir; hatasi gunluk isin cikis kodunu degistirmez (panelde gorunur).
        try:
            _run_unverified(dry_run=False)
        except Exception:  # noqa: BLE001 - kayit job_run'da; gunluk sonuc korunur
            logger.exception("price_unverified basarisiz")
    return result.exit_code


def _run_unverified(*, dry_run: bool) -> int:
    with job_run.track(unverified.JOB, outcomes=True) as run, connect() as conn:
        governor = None if dry_run else wal_pressure.WalGovernor.for_connection(conn)
        result = unverified.refresh(conn, dry_run=dry_run, governor=governor)
        run.detail.update(result.detail())
        if governor is not None:
            run.detail.update(governor.stats.as_detail())
        if result.wal_stopped:
            run.error_summary = f"WAL geri basinci: {result.wal_stopped}"
        code = run.set_outcome(result.outcome, result.reason)
    print(f"price_unverified: {result.outcome} {result.detail()}")
    return code


def _unverified_refresh(args: argparse.Namespace) -> int:
    """Karar 0227: politikali beslemelerde dogrulanamayan teklif/urun kumesini gunceller."""
    return _run_unverified(dry_run=args.dry_run)


def _freshness(args: argparse.Namespace) -> int:
    """YALNIZCA OKUR: bir merchant'in besleme ve offer fiyat tazeligi."""
    with connect() as conn:
        report = freshness.measure(
            conn,
            args.merchant,
            now=datetime.now(UTC),
            max_source_age=timedelta(hours=args.max_source_age_hours),
        )
    for f in report.feeds:
        src = f.source_updated_at.isoformat(timespec="minutes") if f.source_updated_at else "-"
        ok = f.last_success_at.isoformat(timespec="minutes") if f.last_success_at else "-"
        print(
            f"{f.feed_id:>5} {f.external_id:<16} {f.status:<7} {f.state.value:<20} "
            f"kaynak={src} yazim={ok} uye={f.members} hata={f.last_error_code or '-'}"
        )
    print(report.detail())
    return 1 if report.problems else 0


def _quarantine(args: argparse.Namespace) -> int:
    """YALNIZCA OKUR: son tam surumden sonra kayit dususu nedeniyle reddedilen surumler."""
    with connect() as conn:
        feed_id = _feed_id(conn, args.feed) if args.feed else None
        rows = approvals.quarantined(conn, feed_id)
    if not rows:
        print("karantinada surum yok")
        return 0
    for q in rows:
        median = f"{q.median:.0f}" if q.median else "-"
        status = f"onayli (onay {q.approval_id})" if q.approval_id else "onay BEKLIYOR"
        print(
            f"surum {q.snapshot_id:>5} besleme {q.feed_id:>4} kayit={q.records} "
            f"onceki_medyan={median} sha256={q.sha256[:16]} "
            f"{q.completed_at.isoformat(timespec='minutes')} {status}"
        )
    return 0


def _approve_drop(args: argparse.Namespace) -> int:
    """Karantinadaki BIR icerigi acikca onaylar (karar 0152). `--confirm` olmadan yazmaz."""
    with connect() as conn:
        feed_id = _feed_id(conn, args.feed)
        if feed_id is None:
            print(f"besleme yok: {args.feed}", file=sys.stderr)
            return 2
        pending = [
            q for q in approvals.quarantined(conn, feed_id) if q.snapshot_id == args.snapshot
        ]
        if not pending:
            print("bu surum karantinada degil (ya da daha yeni bir tam surum var)", file=sys.stderr)
            return 2
        q = pending[0]
        median = f"{q.median:.0f}" if q.median else "-"
        print(
            f"onaylanacak: surum {q.snapshot_id}, besleme {feed_id}, {q.records} kayit "
            f"(onceki medyan {median}), sha256={q.sha256[:16]}, gecerlilik {args.ttl_days} gun"
        )
        if args.level:
            floor = int(q.records * approvals.LEVEL_MIN_RATIO)
            print(
                f"kapsam: SEVIYE (karar 0175) - {args.ttl_days} gun boyunca bu beslemenin "
                f"{floor} kayittan az olmayan her dosyasi kayit sayisi kapisini gecer"
            )
        if not args.confirm:
            print("yazilmadi: onaylamak icin --confirm ekleyin")
            return 0
        try:
            approval_id = approvals.approve(
                conn,
                feed_id,
                args.snapshot,
                by=args.by,
                reason=args.reason,
                ttl_days=args.ttl_days,
                level=args.level,
            )
        except approvals.ApprovalError as error:
            print(f"onaylanmadi: {error}", file=sys.stderr)
            return 2
    print(f"onay {approval_id} kaydedildi; sonraki senkronizasyonda bu icerik kabul edilir")
    return 0


def _hb_merge(args: argparse.Namespace) -> int:
    """Kapanmis toplama kosusunun ara depo kayitlarini offer modeline birlestirir (0117, 0118)."""
    from feeds.intake import merge_run

    with job_run.track("hb_merge") as run, connect() as conn:
        try:
            report = merge_run(conn, args.run, require_closed=not args.allow_open)
        except (RuntimeError, SyncAborted) as error:
            run.status = "failed"
            run.error_summary = str(getattr(error, "code", error))[:60]
            print(f"durdu: {run.error_summary}", file=sys.stderr)
            return 2
        run.detail.update(
            records=report.records,
            held=report.held,
            discovery_marked=report.discovery_marked,
            discovery_kind_mismatch=report.discovery_kind_mismatch,
        )
        print(f"kosu {args.run}: {report.status} kayit={report.records} {report.detail or ''}")
        print(
            f"kesif defteri: fiyat goruldu={report.discovery_marked}"
            f" tur_uyusmayan(baglanmadi)={report.discovery_kind_mismatch}"
            f" fiyat_sicramasi_bekleyen={report.held}"
        )
        # Teklif urune DOGRUDAN baglanmaz: `python -m catalog_build build --merchant hepsiburada`
        # taslak uretir, kapi + acik yayin ister (karar 0130).
        return 0 if report.status in ("success", "duplicate", "nothing_to_merge", "held") else 1


def _auto_import(args: argparse.Namespace) -> int:
    """Kapanan kosuyu birlestirir, yayinlar, yeni urunlerin vektorunu uretir (karar 0228)."""
    from feeds import auto_import

    opts = auto_import.options_from_env(dry_run=args.dry_run)
    if args.dry_run:
        with connect() as conn:
            result = auto_import.run_import(conn, opts, runner=lambda _args: 0)
        for step in result.planned or ["yapilacak is yok"]:
            print(step)
        return 0
    with job_run.track("collection_import") as run, connect() as conn:
        result = auto_import.run_import(conn, opts, auto_import.subprocess_runner)
        run.detail.update(result.detail())
        run.status = result.status
    print(
        f"birlesen={result.merged} birlesmeyen={result.merge_failed}"
        f" yayin={result.published} bekleyen={result.publish_pending}"
        f" yayin_hata={result.publish_failed} vektor={result.embedded}"
        f" vektor_hata={result.embed_failed} geri_cekilme={result.embed_backoff}"
    )
    return result.exit_code


def main(argv: list[str] | None = None) -> int:
    # Besleme adlari Latin disi olabilir (Admitad: Kiril); konsol kodlamasi dusurmesin.
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is not None:
            reconfigure(encoding="utf-8", errors="replace")
    configure_logging()
    parser = argparse.ArgumentParser(prog="python -m feeds")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("discover")
    p.add_argument("--network")
    p.set_defaults(func=_discover)
    sub.add_parser("list").set_defaults(func=_list)
    p = sub.add_parser("ensure-merchant")
    p.add_argument("--profile", required=True)
    p.set_defaults(func=_ensure_merchant)
    p = sub.add_parser("bind")
    p.add_argument("--feed", required=True, help="kimlik ya da ag:kaynak_kimligi")
    p.add_argument("--merchant", required=True)
    group = p.add_mutually_exclusive_group()
    group.add_argument("--activate", action="store_true")
    group.add_argument("--pause", action="store_true")
    p.add_argument("--allow-stale", action="store_true")
    p.set_defaults(func=_bind)
    for name, func in (("sync", _sync), ("sync-due", _sync_due)):
        p = sub.add_parser(name)
        if name == "sync":
            p.add_argument("--feed", required=True, help="kimlik ya da ag:kaynak_kimligi")
            p.add_argument("--file", help="yerel dosya (dogrulama/test); agdan indirilmez")
        else:
            p.set_defaults(file=None)
        p.add_argument("--max-records", type=int)
        if name == "sync-due":
            p.add_argument("--parallel-downloads", type=int, default=2)
        p.add_argument("--force", action="store_true")
        p.set_defaults(func=func)
    p = sub.add_parser("daily")
    p.add_argument("--merchant", required=True)
    p.add_argument("--parallel-downloads", type=int, default=2)
    p.add_argument("--retries", type=int, default=2, help="gecici hatada ek tur (en fazla 5)")
    p.add_argument("--retry-wait-seconds", type=float, default=600.0)
    p.add_argument("--max-source-age-hours", type=float, default=168.0)
    p.add_argument("--skip-discovery", action="store_true")
    p.add_argument(
        "--budget-hours",
        type=float,
        default=float(
            env("FEED_DAILY_BUDGET_HOURS") or daily.DEFAULT_BUDGET.total_seconds() / 3600
        ),
        help="bu sureden sonra yeni besleme baslamaz, kalanlar ertelenir (karar 0162)",
    )
    p.add_argument(
        "--backup-margin-minutes",
        type=float,
        default=float(
            env("FEED_DAILY_BACKUP_MARGIN_MINUTES")
            or daily.DEFAULT_BACKUP_MARGIN.total_seconds() / 60
        ),
        help="yedek penceresinden (01:20 UTC) bu kadar once yeni besleme baslamaz (karar 0188)",
    )
    p.add_argument(
        "--ignore-backup-window",
        action="store_true",
        help="yedek penceresi kesmesini kapat (yalniz bilincli elle kosu)",
    )
    p.set_defaults(func=_daily)
    p = sub.add_parser("unverified-refresh")
    p.add_argument("--dry-run", action="store_true", help="hesapla, yazma (fark sayilari)")
    p.set_defaults(func=_unverified_refresh)
    p = sub.add_parser("freshness")
    p.add_argument("--merchant", required=True)
    p.add_argument("--max-source-age-hours", type=float, default=168.0)
    p.set_defaults(func=_freshness)
    p = sub.add_parser("quarantine")
    p.add_argument("--feed", help="kimlik ya da ag:kaynak_kimligi (yoksa hepsi)")
    p.set_defaults(func=_quarantine)
    p = sub.add_parser("approve-drop")
    p.add_argument("--feed", required=True, help="kimlik ya da ag:kaynak_kimligi")
    p.add_argument("--snapshot", type=int, required=True, help="karantinadaki surum kimligi")
    p.add_argument("--by", required=True, help="onaylayan kisi")
    p.add_argument("--reason", required=True, help="gerekce (denetim izine yazilir)")
    p.add_argument("--ttl-days", type=int, default=approvals.DEFAULT_TTL_DAYS)
    p.add_argument(
        "--level",
        action="store_true",
        help="icerik yerine boyut seviyesini onayla (icerigi her disa aktarimda degisen kaynak)",
    )
    p.add_argument("--confirm", action="store_true")
    p.set_defaults(func=_approve_drop)
    # `collect-merge` genel addir (karar 0118); `hb-merge` geriye uyumluluk icin kalir.
    for name in ("hb-merge", "collect-merge"):
        p = sub.add_parser(name)
        p.add_argument("--run", type=int, required=True)
        p.add_argument("--allow-open", action="store_true")
        p.set_defaults(func=_hb_merge)
    p = sub.add_parser("auto-import", help="kapanan toplama kosusu -> katalog -> vektor (0228)")
    p.add_argument("--dry-run", action="store_true", help="YALNIZ OKUR: plani yazar")
    p.set_defaults(func=_auto_import)
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
