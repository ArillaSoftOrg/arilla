"""Dogrulanamayan fiyat on hesaplamasi (karar 0227): gercek PostgreSQL.

Senaryolar `packages/core/src/offers/freshness.integration.test.ts` (karar 0156) ile ayni kurali
sabitler: taze / kayip / genc kayip / coklu uyelik / kaynak kesintisi / ayni UTC gunu /
kaynak bayat / kapali besleme / politikasiz besleme. Ayrica: urun kumesi (aktif tekliflerinin
hicbiri dogrulanmamis), artimli ikinci kosunun hicbir satir yazmamasi, kuru calisma, politika
kaldirilinca tablolarin bosalmasi ve kucuk partiyle ayni sonuc.
Kurulum SAHIP rolle, is UYGULAMA rolu baglantisiyla. Yalniz kendi `PREFIX` verisini siler.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

import psycopg
import pytest

from db.connection import database_url
from feeds import unverified

pytestmark = pytest.mark.integration

PREFIX = "test-pu-"
POLICY = {"freshness": {"unverified_after_days": 10}}
TODAY = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)


def at(days_back: float, hour: int = 12) -> datetime:
    return TODAY - timedelta(days=days_back) + timedelta(hours=hour)


def _owner() -> psycopg.Connection:
    return psycopg.connect(database_url("DATABASE_URL_OWNER"))


def _app() -> psycopg.Connection:
    return psycopg.connect(database_url("DATABASE_URL"))


def _cleanup(cur: psycopg.Cursor) -> None:
    # Testler tek kullanimlik veritabaninda kosar; on hesap tablolari baska veri tasimaz.
    cur.execute("DELETE FROM offer_price_unverified")
    cur.execute("DELETE FROM product_price_unverified")
    cur.execute(
        "DELETE FROM feed_source_offer WHERE feed_source_id IN"
        " (SELECT id FROM feed_source WHERE external_id LIKE %s)",
        (PREFIX + "%",),
    )
    cur.execute(
        "DELETE FROM source_snapshot WHERE feed_source_id IN"
        " (SELECT id FROM feed_source WHERE external_id LIKE %s)",
        (PREFIX + "%",),
    )
    cur.execute(
        "DELETE FROM offer WHERE merchant_id IN (SELECT id FROM merchant WHERE slug LIKE %s)",
        (PREFIX + "%",),
    )
    cur.execute("DELETE FROM feed_source WHERE external_id LIKE %s", (PREFIX + "%",))
    cur.execute("DELETE FROM product WHERE slug LIKE %s", (PREFIX + "%",))
    cur.execute("DELETE FROM merchant WHERE slug LIKE %s", (PREFIX + "%",))
    # Baska testlerin politikali beslemesi bu testin kumesini etkilemesin.
    cur.execute(
        "UPDATE feed_source SET config = config - 'freshness'"
        " WHERE config ? 'freshness' AND external_id NOT LIKE %s",
        (PREFIX + "%",),
    )


@dataclass
class World:
    owner: psycopg.Connection
    app: psycopg.Connection
    merchant: int = 0
    serial: int = 0
    o: dict[str, int] = field(default_factory=dict)
    p: dict[str, int] = field(default_factory=dict)

    def q(self, sql: str, params: tuple = ()) -> list[tuple]:
        with self.owner.cursor() as cur:
            cur.execute(sql, params)
            rows = cur.fetchall() if cur.description else []
        self.owner.commit()
        return rows

    def feed(
        self, key: str, config: dict, success_days_back: float = 1, status: str = "active"
    ) -> int:
        return int(
            self.q(
                """INSERT INTO feed_source (network, external_id, merchant_id, status, config,
                                            last_success_at)
                   VALUES ('testpu', %s, %s, %s, %s::jsonb, %s) RETURNING id""",
                (
                    PREFIX + key,
                    self.merchant,
                    status,
                    json.dumps(config),
                    at(success_days_back, 18),
                ),
            )[0][0]
        )

    def snapshots(self, feed_id: int, times: list[datetime]) -> list[int]:
        return [
            int(
                self.q(
                    """INSERT INTO source_snapshot
                         (feed_source_id, status, started_at, completed_at)
                       VALUES (%s, 'complete', %s, %s) RETURNING id""",
                    (feed_id, t, t),
                )[0][0]
            )
            for t in times
        ]

    def product(self, key: str) -> int:
        pid = int(
            self.q(
                "INSERT INTO product (slug, title) VALUES (%s, %s) RETURNING id",
                (PREFIX + key, f"pu {key}"),
            )[0][0]
        )
        self.p[key] = pid
        return pid

    def offer(
        self,
        key: str,
        product: str | None,
        memberships: list[tuple[int, int, datetime]],
        *,
        active: bool = True,
    ) -> int:
        self.serial += 1
        oid = int(
            self.q(
                """INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw,
                                      current_price, currency, is_active, in_stock)
                   VALUES (%s, %s, %s, %s, %s, %s, 'USD', %s, TRUE) RETURNING id""",
                (
                    self.merchant,
                    self.p[product] if product else None,
                    PREFIX + key,
                    f"https://{key}.pu.example.test/u",
                    f"pu {key}",
                    1000 + self.serial,
                    active,
                ),
            )[0][0]
        )
        for feed_id, snapshot_id, seen in memberships:
            self.q(
                """INSERT INTO feed_source_offer (feed_source_id, offer_id, last_snapshot_id,
                                                  first_seen_at, last_seen_at)
                   VALUES (%s, %s, %s, %s, %s)""",
                (feed_id, oid, snapshot_id, seen, seen),
            )
        self.o[key] = oid
        return oid

    def offers(self) -> dict[int, str]:
        return {
            int(r[0]): str(r[1])
            for r in self.q("SELECT offer_id, reason FROM offer_price_unverified")
        }

    def products(self) -> set[int]:
        return {int(r[0]) for r in self.q("SELECT product_id FROM product_price_unverified")}

    def run(self, **kwargs: object) -> unverified.RefreshResult:
        return unverified.refresh(self.app, **kwargs)  # type: ignore[arg-type]


@pytest.fixture
def world() -> Iterator[World]:
    try:
        owner = _owner()
    except psycopg.OperationalError:
        pytest.skip("yerel PostgreSQL yok")
    app = _app()
    with owner.cursor() as cur:
        _cleanup(cur)
        cur.execute(
            """INSERT INTO merchant (slug, name, domain, source_type, is_active, trust_score)
               VALUES (%s, %s, %s, 'affiliate_network', TRUE, 80) RETURNING id""",
            (PREFIX + "m", PREFIX + "m", "pu.example.test"),
        )
        merchant = int(cur.fetchone()[0])  # type: ignore[index]
    owner.commit()
    try:
        yield World(owner=owner, app=app, merchant=merchant)
    finally:
        app.rollback()
        with owner.cursor() as cur:
            _cleanup(cur)
        owner.commit()
        app.close()
        owner.close()


def _scenario(w: World) -> None:
    main = w.feed("main", POLICY)
    snap_a, _b, _c, _d, snap_e = w.snapshots(main, [at(14), at(3), at(2), at(1, 6), at(1, 18)])
    main2 = w.feed("main2", POLICY)
    (snap_m2,) = w.snapshots(main2, [at(1, 18)])
    for key in (
        "taze",
        "kayip",
        "genc",
        "band",
        "kesinti",
        "ayni",
        "kaynak",
        "kapali",
        "politikasiz",
        "karisik",
        "pasif",
    ):
        w.product(key)
    w.offer("taze", "taze", [(main, snap_e, at(1, 18))])
    w.offer("kayip", "kayip", [(main, snap_a, at(12))])
    w.offer("genc", "genc", [(main, snap_a, at(5))])
    w.offer("band", "band", [(main, snap_a, at(12)), (main2, snap_m2, at(1, 18))])
    # Kaynak kesintisi: kayiptan sonra tek basarili gun -> kayip kaniti degil.
    out = w.feed("out", POLICY)
    out_snaps = w.snapshots(out, [at(13), at(1, 6)])
    w.offer("kesinti", "kesinti", [(out, out_snaps[0], at(13))])
    # Ayni UTC gununde iki basarili surum tek gun sayilir.
    same = w.feed("same", POLICY)
    same_snaps = w.snapshots(same, [at(13), at(2, 6), at(2, 18)])
    w.offer("ayni", "ayni", [(same, same_snaps[0], at(13))])
    # Kaynak bayat: 5 gundur basarili surum yok (sinir 3 gun).
    stale_src = w.feed(
        "src", {"freshness": {"unverified_after_days": 10, "source_stale_after_days": 3}}, 5
    )
    (src_snap,) = w.snapshots(stale_src, [at(5)])
    w.offer("kaynak", "kaynak", [(stale_src, src_snap, at(5))])
    # Kapali besleme: politikali ve 'gone'.
    closed = w.feed("closed", POLICY, 1, "gone")
    (closed_snap,) = w.snapshots(closed, [at(1)])
    w.offer("kapali", "kapali", [(closed, closed_snap, at(1))])
    # Politikasiz besleme (Hepsiburada gibi): hic etkilenmez.
    plain = w.feed("plain", {})
    (plain_snap,) = w.snapshots(plain, [at(30)])
    w.offer("politikasiz", "politikasiz", [(plain, plain_snap, at(30))])
    # Urun kumesi: bir teklif kayip + bir teklif taze -> urun dogrulanabilir.
    w.offer("karisik-kayip", "karisik", [(main, snap_a, at(12))])
    w.offer("karisik-taze", "karisik", [(main, snap_e, at(1, 18))])
    # Yalniz pasif (kayip) teklifli urun gizlenmez (aktif teklifi yok).
    w.offer("pasif", "pasif", [(main, snap_a, at(12))], active=False)


def test_rule_matches_decision_0156(world: World) -> None:
    _scenario(world)
    result = world.run()
    assert result.outcome == "completed"
    o = world.o
    assert world.offers() == {
        o["kayip"]: "offer_missing",
        o["kaynak"]: "source_stale",
        o["kapali"]: "feed_closed",
        o["karisik-kayip"]: "offer_missing",
        o["pasif"]: "offer_missing",
    }
    p = world.p
    assert world.products() == {p["kayip"], p["kaynak"], p["kapali"]}
    assert result.offers_unverified == 5
    assert result.products_unverified == 3


def test_second_run_writes_nothing(world: World) -> None:
    _scenario(world)
    world.run()
    again = world.run()
    assert again.outcome == "completed"
    assert sum(again.written.values()) == 0


def test_re_seen_offer_leaves_both_tables(world: World) -> None:
    _scenario(world)
    world.run()
    world.q(
        "UPDATE feed_source_offer SET last_seen_at = now(), last_snapshot_id ="
        " (SELECT max(s.id) FROM source_snapshot s"
        "   WHERE s.feed_source_id = feed_source_offer.feed_source_id)"
        " WHERE offer_id = %s",
        (world.o["kayip"],),
    )
    world.run()
    assert world.o["kayip"] not in world.offers()
    assert world.p["kayip"] not in world.products()


def test_dry_run_writes_nothing(world: World) -> None:
    _scenario(world)
    result = world.run(dry_run=True)
    assert result.offers_unverified == 5
    assert result.written["_pu_offer_ins_pending"] == 5
    assert world.offers() == {}
    assert world.products() == set()


def test_small_batches_give_same_result(world: World) -> None:
    _scenario(world)
    world.run(batch=1)
    o = world.o
    assert set(world.offers()) == {
        o["kayip"],
        o["kaynak"],
        o["kapali"],
        o["karisik-kayip"],
        o["pasif"],
    }


def test_removing_policy_empties_tables(world: World) -> None:
    _scenario(world)
    world.run()
    world.q(
        "UPDATE feed_source SET config = config - 'freshness' WHERE external_id LIKE %s",
        (PREFIX + "%",),
    )
    result = world.run()
    assert (result.outcome, result.reason) == ("no_input", "no_policy")
    assert world.offers() == {}
    assert world.products() == set()


def test_lock_busy_skips(world: World) -> None:
    with world.owner.cursor() as cur:
        cur.execute("SELECT pg_advisory_lock(hashtext(%s))", (unverified.LOCK_KEY,))
    try:
        result = world.run()
        assert (result.outcome, result.reason) == ("skipped_locked", "lock_busy")
    finally:
        with world.owner.cursor() as cur:
            cur.execute("SELECT pg_advisory_unlock(hashtext(%s))", (unverified.LOCK_KEY,))
        world.owner.commit()
