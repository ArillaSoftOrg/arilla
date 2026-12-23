"""Canli kur: exchangerate.dev (karar 0255).

Ucretsiz plan: 15 dakika gecikmeli, 5.000 istek/ay, 10 istek/dk. Anahtar yalnizca
ortam degiskeninde (`EXCHANGERATE_DEV_API_KEY`); hicbir log/hata metnine yazilmaz.

Kur uydurulmaz ve eski/hatali veri gecerli kuru ezmez. Reddedilen satir YAZILMAZ:

- `result != success`, bilinmeyen sembol, `stale=true`;
- oran sonlu ve > 0 degilse;
- `effective_at` gelecekte ya da cok eskiyse (piyasa aciksa 2 saatten eskiyse);
- son kabul edilen canli orandan (taze ise) ya da TCMB'den (taze ise) %3'ten fazla sapiyorsa.

Satir `fx_rate_live`'a eklenir (APPEND-ONLY); tekillik saglayicinin `effective_at` zamanidir,
piyasa kapaliyken ayni deger tekrar yazilmaz. Arama bu tabloyu okur (core, ayri PR);
TCMB (`fx_rate`) resmi yedek olarak kalir.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

import httpx
import psycopg

SOURCE = "exchangerate_dev"
API_URL = "https://api.exchangerate.dev/v1/latest/{base}"
KEY_ENV = "EXCHANGERATE_DEV_API_KEY"

#: Reddetme esikleri (karar 0255 madde 3).
MAX_DEVIATION = Decimal("0.03")
MAX_AGE = timedelta(hours=96)
MAX_AGE_OPEN_SESSION = timedelta(hours=2)
FUTURE_SKEW = timedelta(minutes=5)
#: Sapma karsilastirmasi icin onceki canli kur ne kadar tazeyse referans sayilir.
PREVIOUS_LIVE_FRESH = timedelta(hours=6)
#: TCMB referansi (`pricing/fx.ts` MAX_RATE_AGE_DAYS ile ayni 4 gun).
TCMB_REFERENCE_MAX_AGE_DAYS = 4
RATE_QUANTUM = Decimal("0.00000001")


class FxLiveUnavailable(Exception):
    """Saglayicidan kullanilabilir yanit alinamadi. Mesaj kisa bir kod; anahtar/adres icermez."""


@dataclass(frozen=True)
class LiveRate:
    base: str
    quote: str
    rate: Decimal
    effective_at: datetime
    market_session: str | None
    is_derived: bool


@dataclass(frozen=True)
class Rejection:
    base: str
    quote: str
    reason: str


def api_key() -> str | None:
    """Anahtar: bos ya da yalnizca bosluktan olusuyorsa yok sayilir; tirnak/bosluk kirpilir."""
    raw = os.environ.get(KEY_ENV, "").strip().strip("\"'").strip()
    return raw or None


def _parse_time(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return None
    return parsed.astimezone(UTC)


def _parse_rate(value: Any) -> Decimal | None:
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return None
    try:
        rate = Decimal(str(value))
    except InvalidOperation:
        return None
    if not rate.is_finite() or rate <= 0:
        return None
    try:
        return rate.quantize(RATE_QUANTUM)
    except InvalidOperation:
        return None


def parse_latest(
    payload: Any, base: str, symbols: list[str], now: datetime
) -> tuple[list[LiveRate], list[Rejection]]:
    """`/v1/latest/{base}` yanitini dogrular. Yapisal bozukluk -> FxLiveUnavailable;
    sembol bazli sorun -> Rejection (digerleri etkilenmez)."""
    if not isinstance(payload, dict):
        raise FxLiveUnavailable("live_shape")
    if payload.get("result") != "success":
        code = payload.get("code")
        safe = code if isinstance(code, str) and code.replace("_", "").isalnum() else "unknown"
        raise FxLiveUnavailable(f"live_result_{safe}"[:60])
    if payload.get("base") != base:
        raise FxLiveUnavailable("live_base")
    rates = payload.get("rates")
    stale = payload.get("stale") or {}
    effective = payload.get("effective_at") or {}
    derived = set(payload.get("derived_symbols") or [])
    session_raw = payload.get("market_session")
    session = session_raw if isinstance(session_raw, str) and session_raw else None
    if (
        not isinstance(rates, dict)
        or not isinstance(stale, dict)
        or not isinstance(effective, dict)
    ):
        raise FxLiveUnavailable("live_shape")

    accepted: list[LiveRate] = []
    rejected: list[Rejection] = []
    for symbol in symbols:
        if symbol not in rates:
            rejected.append(Rejection(base, symbol, "missing"))
            continue
        rate = _parse_rate(rates[symbol])
        if rate is None:
            rejected.append(Rejection(base, symbol, "invalid_rate"))
            continue
        if stale.get(symbol) is not False:
            rejected.append(Rejection(base, symbol, "stale"))
            continue
        at = _parse_time(effective.get(symbol))
        if at is None:
            rejected.append(Rejection(base, symbol, "invalid_effective_at"))
            continue
        if at > now + FUTURE_SKEW:
            rejected.append(Rejection(base, symbol, "future"))
            continue
        age = now - at
        if age > MAX_AGE:
            rejected.append(Rejection(base, symbol, "too_old"))
            continue
        if session == "open" and age > MAX_AGE_OPEN_SESSION:
            rejected.append(Rejection(base, symbol, "stale_open_session"))
            continue
        accepted.append(LiveRate(base, symbol, rate, at, session, symbol in derived))
    return accepted, rejected


def deviates(rate: Decimal, reference: Decimal | None) -> bool:
    """`reference`'a gore sapma `MAX_DEVIATION`'dan buyukse True. Referans yoksa False."""
    if reference is None or reference <= 0:
        return False
    return abs(rate - reference) / reference > MAX_DEVIATION


def apply_references(
    rates: list[LiveRate], references: dict[tuple[str, str], list[Decimal]]
) -> tuple[list[LiveRate], list[Rejection]]:
    """Her kabul adayini taze referanslarla (onceki canli, TCMB) karsilastirir."""
    kept: list[LiveRate] = []
    rejected: list[Rejection] = []
    for item in rates:
        refs = references.get((item.base, item.quote), [])
        if any(deviates(item.rate, ref) for ref in refs):
            rejected.append(Rejection(item.base, item.quote, "deviation"))
        else:
            kept.append(item)
    return kept, rejected


def should_skip_weekend(now: datetime) -> bool:
    """Doviz piyasasi kapaliyken (Cuma 22:30 UTC - Pazar 21:45 UTC) kota harcama.

    Cuma kapanisi 21:59 UTC + 15 dk gecikme; Pazar acilisi ~22:00 UTC. Tatil gunleri
    atlanmaz (saglayici ayni degeri dondurur, `effective_at` tekilligi tekrar yazmaz).
    """
    moment = now.astimezone(UTC)
    minutes = moment.hour * 60 + moment.minute
    weekday = moment.weekday()  # Pzt=0 ... Paz=6
    if weekday == 4:
        return minutes >= 22 * 60 + 30
    if weekday == 5:
        return True
    if weekday == 6:
        return minutes < 21 * 60 + 45
    return False


def fetch_latest(
    base: str, symbols: list[str], key: str, client: httpx.Client | None = None
) -> Any:
    """Tek deneme (zamanlayici 15 dakika sonra yeniden dener). Anahtar hicbir yere yazilmaz."""
    http = client or httpx.Client(timeout=15.0)
    try:
        response = http.get(
            API_URL.format(base=base),
            params={"symbols": ",".join(symbols)},
            headers={"Authorization": f"Bearer {key}"},
        )
    except httpx.HTTPError as error:
        raise FxLiveUnavailable("live_network") from error
    finally:
        if client is None:
            http.close()
    if response.status_code in (401, 403):
        raise FxLiveUnavailable(f"live_auth_{response.status_code}")
    if response.status_code == 429:
        raise FxLiveUnavailable("live_rate_limited")
    if response.status_code != 200:
        raise FxLiveUnavailable(f"live_http_{response.status_code}")
    try:
        return response.json()
    except ValueError as error:
        raise FxLiveUnavailable("live_json") from error


def load_references(
    conn: psycopg.Connection, pairs: list[tuple[str, str]], now: datetime
) -> dict[tuple[str, str], list[Decimal]]:
    """Taze referanslar: son canli kur (<= 6 saat) ve son TCMB satis kuru (<= 4 gun)."""
    references: dict[tuple[str, str], list[Decimal]] = {pair: [] for pair in pairs}
    with conn.cursor() as cur:
        for base, quote in pairs:
            cur.execute(
                """SELECT rate FROM fx_rate_live
                    WHERE source = %s AND base = %s AND quote = %s AND effective_at >= %s
                    ORDER BY effective_at DESC LIMIT 1""",
                (SOURCE, base, quote, now - PREVIOUS_LIVE_FRESH),
            )
            row = cur.fetchone()
            if row:
                references[(base, quote)].append(Decimal(row[0]))
            cur.execute(
                """SELECT rate FROM fx_rate
                    WHERE source = 'tcmb' AND base = %s AND quote = %s
                      AND rate_kind = 'forex_selling' AND effective_date >= %s
                    ORDER BY effective_date DESC LIMIT 1""",
                (base, quote, (now - timedelta(days=TCMB_REFERENCE_MAX_AGE_DAYS)).date()),
            )
            row = cur.fetchone()
            if row:
                references[(base, quote)].append(Decimal(row[0]))
    return references


def store(conn: psycopg.Connection, rates: list[LiveRate]) -> int:
    """Eklenen satir sayisi (ayni `effective_at` ikinci kez yazilmaz)."""
    inserted = 0
    with conn.cursor() as cur:
        for item in rates:
            cur.execute(
                """INSERT INTO fx_rate_live
                       (source, base, quote, rate, effective_at, market_session, is_derived)
                   VALUES (%s, %s, %s, %s, %s, %s, %s)
                   ON CONFLICT (source, base, quote, effective_at) DO NOTHING""",
                (
                    SOURCE,
                    item.base,
                    item.quote,
                    item.rate,
                    item.effective_at,
                    item.market_session,
                    item.is_derived,
                ),
            )
            inserted += cur.rowcount
    return inserted
