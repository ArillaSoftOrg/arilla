"""Dogrulanamayan fiyatin gece on hesaplamasi (karar 0227; kural karar 0156).

Karar 0156'nin tazelik kurali (`feed_source.config.freshness`) okuma aninda her aday icin
hesaplaniyordu (`packages/core/src/offers/freshness.ts`); uretimde aramayi ~2,7 kat yavaslatti.
Bu is karari BIR KEZ verir ve iki dar tabloya ARTIMLI yazar; istek yolu birincil anahtarla okur:

- `offer_price_unverified`: politikali uyeliklerinin HEPSI bayat olan teklif (yokluk = dogrulanmis).
- `product_price_unverified`: aktif teklifi olan ve aktif tekliflerinin HICBIRI dogrulanmamis urun.

Kural `freshness.ts` ile BIREBIR aynidir (testle sabitlenir). Uyelik bayattir:
  besleme `disabled`/`gone`                                         -> `feed_closed`
  ya da `source_stale_after_days` tanimli ve son basarili surum ondan eski -> `source_stale`
  ya da `last_seen_at` `unverified_after_days`'ten eski VE son goruldugu surumden sonra en az
        `min_absent_days` farkli UTC gunune yayilan `complete` surum var     -> `offer_missing`
Politikasiz uyelik sayilmaz; politikali uyeliklerinden biri tazeyse teklif dogrulanmistir.

Yazim: hedef kume oturuma ozel gecici tabloda hesaplanir, yalniz FARK yazilir (cikanlar silinir,
girenler eklenir, nedeni/urunu degisenler guncellenir). Partiler arasinda WAL geri basinci
(karar 0134/0185). Ayni durumda ikinci kosu hicbir satir yazmaz (kural 7). `offer`, `product`
ve `price_point` satirlarina DOKUNULMAZ. Hic politika yoksa tablolar bosaltilir (`no_input`).
"""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field

import psycopg

from db import wal_pressure

logger = logging.getLogger(__name__)

JOB = "price_unverified"
#: Ayni anda tek kosu (gunluk is ile elle kosu cakismasin).
LOCK_KEY = "arilla:price_unverified"
#: Parti basina satir (silme/ekleme/guncelleme); dar satir, kisa islem.
BATCH = 50_000
REASONS = ("offer_missing", "source_stale", "feed_closed")


def _config_int(field_name: str) -> str:
    """`freshness.ts` `configInt`: yalniz 1-3 haneli tamsayi okunur, bozuk deger NULL."""
    path = f"f.config #>> '{{freshness,{field_name}}}'"
    return f"CASE WHEN {path} ~ '^[0-9]{{1,3}}$' THEN ({path})::int END"


POLICY_SQL = f"""
SELECT f.id
  FROM feed_source f
 WHERE NULLIF({_config_int("unverified_after_days")}, 0) IS NOT NULL
 ORDER BY f.id
"""

#: Politikali beslemenin ayarlari (freshness.ts ile ayni varsayilanlar).
FEEDS_SQL = f"""
CREATE TEMP TABLE _pu_feed ON COMMIT PRESERVE ROWS AS
SELECT f.id AS feed_id,
       f.status IN ('disabled', 'gone') AS closed,
       (NULLIF({_config_int("source_stale_after_days")}, 0) IS NOT NULL
        AND (f.last_success_at IS NULL
             OR f.last_success_at
                < now()
                  - make_interval(days => NULLIF({_config_int("source_stale_after_days")}, 0))))
         AS source_stale,
       NULLIF({_config_int("unverified_after_days")}, 0) AS unverified_days,
       GREATEST(COALESCE({_config_int("min_absent_days")}, 2), 1) AS min_absent_days
  FROM feed_source f
 WHERE NULLIF({_config_int("unverified_after_days")}, 0) IS NOT NULL
"""

#: Teklifsiz tamamlanmis surumlerin yayildigi farkli UTC gunu: uyelik satiri basina DEGIL,
#: (besleme, son surum) grubu basina bir kez (birkac yuz grup).
ABSENT_SQL = """
CREATE TEMP TABLE _pu_absent ON COMMIT PRESERVE ROWS AS
SELECT g.feed_source_id AS feed_id, g.last_snapshot_id,
       (SELECT count(DISTINCT (s.completed_at AT TIME ZONE 'UTC')::date)
          FROM source_snapshot s
         WHERE s.feed_source_id = g.feed_source_id AND s.status = 'complete'
           AND s.id > g.last_snapshot_id) AS absent_days
  FROM (SELECT DISTINCT m.feed_source_id, m.last_snapshot_id
          FROM feed_source_offer m JOIN _pu_feed pf ON pf.feed_id = m.feed_source_id) g
"""

#: Hedef kume: politikali uyeliklerinin HEPSI bayat olan teklif. Neden onceligi: kapali besleme >
#: kaynak bayat > teklif kayip (en kucuk sira kazanir).
WANT_SQL = """
CREATE TEMP TABLE _pu_want ON COMMIT PRESERVE ROWS AS
SELECT x.offer_id, o.product_id,
       (ARRAY['feed_closed', 'source_stale', 'offer_missing'])[x.rank] AS reason
  FROM (
    SELECT m.offer_id,
           bool_and(y.rank IS NOT NULL) AS all_stale,
           min(y.rank) AS rank
      FROM feed_source_offer m
      JOIN _pu_feed pf ON pf.feed_id = m.feed_source_id
      JOIN _pu_absent a ON a.feed_id = m.feed_source_id AND a.last_snapshot_id = m.last_snapshot_id
     CROSS JOIN LATERAL (
       SELECT CASE
                WHEN pf.closed THEN 1
                WHEN pf.source_stale THEN 2
                WHEN m.last_seen_at < now() - make_interval(days => pf.unverified_days)
                     AND a.absent_days >= pf.min_absent_days THEN 3
              END AS rank
     ) y
     GROUP BY m.offer_id
  ) x
  JOIN offer o ON o.id = x.offer_id
 WHERE x.all_stale
"""

#: Hedef urun kumesi: aktif teklifi var ve aktif tekliflerinin hicbiri dogrulanmis degil.
#: (`freshness.ts` `productHasVerifiableOfferSql`: aktif teklifsiz urun gorunur kalir.)
WANT_PRODUCTS_SQL = """
CREATE TEMP TABLE _pu_want_product ON COMMIT PRESERVE ROWS AS
SELECT DISTINCT w.product_id
  FROM _pu_want w
  JOIN offer o ON o.product_id = w.product_id AND o.is_active
 WHERE w.product_id IS NOT NULL
   AND NOT EXISTS (
       SELECT 1 FROM offer v
        WHERE v.product_id = w.product_id AND v.is_active
          AND NOT EXISTS (SELECT 1 FROM _pu_want w2 WHERE w2.offer_id = v.id))
"""

#: Fark kumeleri (silinecek / eklenecek / degisen). Parti sinirlari icin sira numarasi tasir.
DIFF_SQL = """
CREATE TEMP TABLE _pu_offer_del ON COMMIT PRESERVE ROWS AS
SELECT u.offer_id AS id FROM offer_price_unverified u
 WHERE NOT EXISTS (SELECT 1 FROM _pu_want w WHERE w.offer_id = u.offer_id);
CREATE TEMP TABLE _pu_offer_ins ON COMMIT PRESERVE ROWS AS
SELECT w.offer_id AS id FROM _pu_want w
 WHERE NOT EXISTS (SELECT 1 FROM offer_price_unverified u WHERE u.offer_id = w.offer_id);
CREATE TEMP TABLE _pu_offer_upd ON COMMIT PRESERVE ROWS AS
SELECT w.offer_id AS id FROM _pu_want w JOIN offer_price_unverified u ON u.offer_id = w.offer_id
 WHERE u.reason IS DISTINCT FROM w.reason OR u.product_id IS DISTINCT FROM w.product_id;
CREATE TEMP TABLE _pu_product_del ON COMMIT PRESERVE ROWS AS
SELECT u.product_id AS id FROM product_price_unverified u
 WHERE NOT EXISTS (SELECT 1 FROM _pu_want_product w WHERE w.product_id = u.product_id);
CREATE TEMP TABLE _pu_product_ins ON COMMIT PRESERVE ROWS AS
SELECT w.product_id AS id FROM _pu_want_product w
 WHERE NOT EXISTS (SELECT 1 FROM product_price_unverified u WHERE u.product_id = w.product_id);
"""

#: (fark tablosu, parti SQL'i). Her parti `%(lo)s <= id < %(hi)s` araligini isler.
STEPS: tuple[tuple[str, str], ...] = (
    (
        "_pu_offer_del",
        """DELETE FROM offer_price_unverified u USING _pu_offer_del d
            WHERE u.offer_id = d.id AND d.id >= %(lo)s AND d.id < %(hi)s""",
    ),
    (
        "_pu_offer_upd",
        """UPDATE offer_price_unverified u SET reason = w.reason, product_id = w.product_id
             FROM _pu_offer_upd d JOIN _pu_want w ON w.offer_id = d.id
            WHERE u.offer_id = d.id AND d.id >= %(lo)s AND d.id < %(hi)s""",
    ),
    (
        "_pu_offer_ins",
        """INSERT INTO offer_price_unverified (offer_id, product_id, reason)
           SELECT w.offer_id, w.product_id, w.reason
             FROM _pu_offer_ins d JOIN _pu_want w ON w.offer_id = d.id
            WHERE d.id >= %(lo)s AND d.id < %(hi)s
              AND EXISTS (SELECT 1 FROM offer o WHERE o.id = d.id)  -- arada silinen teklif (FK)
           ON CONFLICT (offer_id) DO NOTHING""",
    ),
    (
        "_pu_product_del",
        """DELETE FROM product_price_unverified u USING _pu_product_del d
            WHERE u.product_id = d.id AND d.id >= %(lo)s AND d.id < %(hi)s""",
    ),
    (
        "_pu_product_ins",
        """INSERT INTO product_price_unverified (product_id)
           SELECT d.id FROM _pu_product_ins d
            WHERE d.id >= %(lo)s AND d.id < %(hi)s
              AND EXISTS (SELECT 1 FROM product p WHERE p.id = d.id)  -- arada silinen urun (FK)
           ON CONFLICT (product_id) DO NOTHING""",
    ),
)


@dataclass
class RefreshResult:
    """Kosu sayaclari ve sonucu (karar 0174)."""

    outcome: str = "completed"
    reason: str | None = None
    policy_feeds: int = 0
    offers_unverified: int = 0
    products_unverified: int = 0
    written: dict[str, int] = field(default_factory=dict)
    wal_stopped: str | None = None
    dry_run: bool = False
    duration_s: float = 0.0

    def detail(self) -> dict[str, object]:
        out: dict[str, object] = {
            "policy_feeds": self.policy_feeds,
            "offers_unverified": self.offers_unverified,
            "products_unverified": self.products_unverified,
            "dry_run": self.dry_run,
            "duration_s": round(self.duration_s, 1),
        }
        out.update({k.removeprefix("_pu_"): v for k, v in self.written.items()})
        if self.wal_stopped:
            out["wal_stopped"] = self.wal_stopped
        return out


TEMP_TABLES = (
    "_pu_feed",
    "_pu_absent",
    "_pu_want",
    "_pu_want_product",
    "_pu_offer_del",
    "_pu_offer_ins",
    "_pu_offer_upd",
    "_pu_product_del",
    "_pu_product_ins",
)


def _drop_temp(cur: psycopg.Cursor) -> None:
    for name in TEMP_TABLES:
        cur.execute(f"DROP TABLE IF EXISTS {name}")  # sabit adlar; kullanici girdisi yok


def _count(cur: psycopg.Cursor, table: str) -> int:
    cur.execute(f"SELECT count(*) FROM {table}")  # sabit adlar
    row = cur.fetchone()
    return int(row[0]) if row else 0


def _compute(conn: psycopg.Connection, *, empty: bool) -> None:
    """Hedef ve fark kumelerini oturuma ozel gecici tablolara yazar (kalici yazim yok)."""
    with conn.cursor() as cur:
        _drop_temp(cur)
        cur.execute(FEEDS_SQL)
        if empty:
            # Politika yok: hedef kume bos, mevcut satirlarin hepsi silinir.
            cur.execute(
                "CREATE TEMP TABLE _pu_absent"
                " (feed_id bigint, last_snapshot_id bigint, absent_days int)"
            )
            cur.execute(
                "CREATE TEMP TABLE _pu_want (offer_id bigint, product_id bigint, reason text)"
            )
            cur.execute("CREATE TEMP TABLE _pu_want_product (product_id bigint)")
        else:
            cur.execute(ABSENT_SQL)
            cur.execute("CREATE INDEX ON _pu_absent (feed_id, last_snapshot_id)")
            cur.execute(WANT_SQL)
            cur.execute("CREATE UNIQUE INDEX ON _pu_want (offer_id)")
            cur.execute("CREATE INDEX ON _pu_want (product_id)")
            cur.execute("ANALYZE _pu_want")
            cur.execute(WANT_PRODUCTS_SQL)
            cur.execute("CREATE UNIQUE INDEX ON _pu_want_product (product_id)")
        cur.execute(DIFF_SQL)
        for name, _sql in STEPS:
            cur.execute(f"CREATE UNIQUE INDEX ON {name} (id)")  # sabit adlar
    conn.commit()


def _apply(
    conn: psycopg.Connection,
    result: RefreshResult,
    governor: wal_pressure.WalGovernor | None,
    batch: int,
) -> None:
    """Fark kumelerini partiler halinde yazar; her parti ayri islem, oncesinde WAL denetimi."""
    for table, sql in STEPS:
        done = 0
        lo = 0
        while True:
            with conn.cursor() as cur:
                # Sonraki partinin ust siniri: `lo`dan itibaren `batch`inci id (yoksa sonsuz).
                cur.execute(
                    f"SELECT id FROM {table} WHERE id >= %s ORDER BY id OFFSET %s LIMIT 1",
                    (lo, batch),
                )
                row = cur.fetchone()
                cur.execute(f"SELECT EXISTS (SELECT 1 FROM {table} WHERE id >= %s)", (lo,))
                more = bool(cur.fetchone()[0])  # type: ignore[index]
            conn.commit()
            if not more:
                break
            hi = int(row[0]) if row else 2**62
            if governor is not None and not governor.before_batch():
                result.wal_stopped = governor.stopped_reason or "stopped"
                result.written[table] = done
                return
            with conn.cursor() as cur:
                cur.execute(sql, {"lo": lo, "hi": hi})
                done += max(cur.rowcount, 0)
            conn.commit()
            lo = hi
        result.written[table] = done


def refresh(
    conn: psycopg.Connection,
    *,
    dry_run: bool = False,
    governor: wal_pressure.WalGovernor | None = None,
    batch: int = BATCH,
    monotonic: Callable[[], float] = time.monotonic,
) -> RefreshResult:
    """Tek kosu. Kilit tutuluyorsa `skipped_locked`; politika yoksa tablolari bosaltir."""
    started = monotonic()
    result = RefreshResult(dry_run=dry_run)
    with conn.cursor() as cur:
        cur.execute("SELECT pg_try_advisory_lock(hashtext(%s))", (LOCK_KEY,))
        locked = bool(cur.fetchone()[0])  # type: ignore[index]
    conn.commit()
    if not locked:
        result.outcome, result.reason = "skipped_locked", "lock_busy"
        return result
    try:
        with conn.cursor() as cur:
            cur.execute(POLICY_SQL)
            result.policy_feeds = len(cur.fetchall())
        conn.commit()
        empty = result.policy_feeds == 0
        _compute(conn, empty=empty)
        with conn.cursor() as cur:
            result.offers_unverified = _count(cur, "_pu_want")
            result.products_unverified = _count(cur, "_pu_want_product")
            pending = {name: _count(cur, name) for name, _sql in STEPS}
        conn.commit()
        if dry_run:
            result.written = {f"{k}_pending": v for k, v in pending.items()}
        else:
            _apply(conn, result, governor, batch)
        if result.wal_stopped:
            result.outcome, result.reason = "partial", "wal_stopped"
        elif empty:
            result.outcome, result.reason = "no_input", "no_policy"
    finally:
        with conn.cursor() as cur:
            _drop_temp(cur)
            cur.execute("SELECT pg_advisory_unlock(hashtext(%s))", (LOCK_KEY,))
        conn.commit()
        result.duration_s = monotonic() - started
    logger.info("price_unverified: %s", result.detail())
    return result
