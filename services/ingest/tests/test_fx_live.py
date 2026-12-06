"""Canli kur dogrulama ve kayit (karar 0255). Ag yok: yanitlar elle uretilir."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import httpx
import psycopg
import pytest

from db.connection import database_url
from pricing import fx_live
from pricing.fx_live import FxLiveUnavailable, LiveRate

NOW = datetime(2026, 12, 7, 10, 0, tzinfo=UTC)  # Pazartesi


def payload(**over: Any) -> dict[str, Any]:
    at = (NOW - timedelta(minutes=15)).strftime("%Y-%m-%dT%H:%M:%SZ")
    body: dict[str, Any] = {
        "result": "success",
        "base": "USD",
        "market_session": "open",
        "rates": {"TRY": 50.957},
        "effective_at": {"TRY": at},
        "stale": {"TRY": False},
        "derived_symbols": [],
    }
    body.update(over)
    return body


def test_gecerli_yanit_kabul_edilir() -> None:
    accepted, rejected = fx_live.parse_latest(payload(), "USD", ["TRY"], NOW)
    assert rejected == []
    assert accepted == [
        LiveRate("USD", "TRY", Decimal("50.95700000"), NOW - timedelta(minutes=15), "open", False)
    ]


@pytest.mark.parametrize(
    ("over", "reason"),
    [
        ({"rates": {}}, "missing"),
        ({"rates": {"TRY": 0}}, "invalid_rate"),
        ({"rates": {"TRY": -1}}, "invalid_rate"),
        ({"rates": {"TRY": "abc"}}, "invalid_rate"),
        ({"rates": {"TRY": float("inf")}}, "invalid_rate"),
        ({"rates": {"TRY": True}}, "invalid_rate"),
        ({"stale": {"TRY": True}}, "stale"),
        ({"stale": {}}, "stale"),
        ({"effective_at": {}}, "invalid_effective_at"),
        ({"effective_at": {"TRY": "2026-12-07T09:45:00"}}, "invalid_effective_at"),
        ({"effective_at": {"TRY": "2026-12-07T11:00:00Z"}}, "future"),
        ({"effective_at": {"TRY": "2026-12-01T09:45:00Z"}}, "too_old"),
        # Piyasa aciksa 2 saatten eski veri "canli" sayilmaz.
        ({"effective_at": {"TRY": "2026-12-07T07:00:00Z"}}, "stale_open_session"),
    ],
)
def test_sembol_reddi(over: dict[str, Any], reason: str) -> None:
    accepted, rejected = fx_live.parse_latest(payload(**over), "USD", ["TRY"], NOW)
    assert accepted == []
    assert [r.reason for r in rejected] == [reason]


def test_hafta_sonu_eski_ama_gecerli_kapanis_kabul_edilir() -> None:
    weekend = datetime(2026, 12, 6, 19, 44, tzinfo=UTC)
    body = payload(
        market_session="weekend",
        effective_at={"TRY": "2026-12-04T21:59:59Z"},
    )
    accepted, rejected = fx_live.parse_latest(body, "USD", ["TRY"], weekend)
    assert rejected == [] and len(accepted) == 1
    assert accepted[0].market_session == "weekend"


@pytest.mark.parametrize(
    "body",
    [
        None,
        [],
        {"result": "error", "code": "invalid_pair"},
        {"result": "error", "code": "bad key=secret"},
        payload(base="EUR"),
        payload(rates=[]),
    ],
)
def test_yapisal_bozukluk_firlatir(body: Any) -> None:
    with pytest.raises(FxLiveUnavailable) as error:
        fx_live.parse_latest(body, "USD", ["TRY"], NOW)
    assert "secret" not in str(error.value)


def test_turetilmis_sembol_isaretlenir() -> None:
    accepted, _ = fx_live.parse_latest(payload(derived_symbols=["TRY"]), "USD", ["TRY"], NOW)
    assert accepted[0].is_derived is True


def rate(value: str) -> LiveRate:
    return LiveRate("USD", "TRY", Decimal(value), NOW, "open", False)


def test_sapma_esigi() -> None:
    assert not fx_live.deviates(Decimal("50.9"), None)
    assert not fx_live.deviates(Decimal("52.0"), Decimal("50.9"))  # %2,2
    assert fx_live.deviates(Decimal("53.0"), Decimal("50.9"))  # %4,1
    assert fx_live.deviates(Decimal("48.0"), Decimal("50.9"))  # -%5,7


def test_referansla_sapan_deger_reddedilir_digeri_kalir() -> None:
    refs = {("USD", "TRY"): [Decimal("50.9"), Decimal("50.95")]}
    kept, rejected = fx_live.apply_references([rate("51.0"), rate("60.0")], refs)
    assert [r.rate for r in kept] == [Decimal("51.0")]
    assert [x.reason for x in rejected] == ["deviation"]


def test_referans_yoksa_kabul() -> None:
    kept, rejected = fx_live.apply_references([rate("60.0")], {("USD", "TRY"): []})
    assert len(kept) == 1 and rejected == []


# Pzt=2026-12-07; Cuma=2026-12-04; Cumartesi=12-05; Pazar=12-06.
@pytest.mark.parametrize(
    ("moment", "skip"),
    [
        (datetime(2026, 12, 4, 22, 29, tzinfo=UTC), False),
        (datetime(2026, 12, 4, 22, 30, tzinfo=UTC), True),
        (datetime(2026, 12, 5, 3, 0, tzinfo=UTC), True),
        (datetime(2026, 12, 6, 21, 44, tzinfo=UTC), True),
        (datetime(2026, 12, 6, 21, 45, tzinfo=UTC), False),
        (datetime(2026, 12, 7, 10, 0, tzinfo=UTC), False),
    ],
)
def test_hafta_sonu_atlama_penceresi(moment: datetime, skip: bool) -> None:
    assert fx_live.should_skip_weekend(moment) is skip


def test_anahtar_okuma_tirnak_ve_bosluk(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(fx_live.KEY_ENV, '  "abc123"  ')
    assert fx_live.api_key() == "abc123"
    monkeypatch.setenv(fx_live.KEY_ENV, "   ")
    assert fx_live.api_key() is None
    monkeypatch.delenv(fx_live.KEY_ENV)
    assert fx_live.api_key() is None


def client(handler: Any) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_fetch_basarili_anahtar_baslikta_adres_temiz() -> None:
    seen: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["auth"] = request.headers.get("authorization", "")
        seen["url"] = str(request.url)
        return httpx.Response(200, json=payload())

    body = fx_live.fetch_latest("USD", ["TRY"], "k3y", client(handler))
    assert body["result"] == "success"
    assert seen["auth"] == "Bearer k3y"
    assert "k3y" not in seen["url"]  # anahtar adrese degil basliga konur


@pytest.mark.parametrize(
    ("status", "code"),
    [
        (401, "live_auth_401"),
        (403, "live_auth_403"),
        (429, "live_rate_limited"),
        (500, "live_http_500"),
    ],
)
def test_fetch_hata_kodlari_anahtar_icermez(status: int, code: str) -> None:
    with pytest.raises(FxLiveUnavailable) as error:
        fx_live.fetch_latest(
            "USD", ["TRY"], "k3y", client(lambda r: httpx.Response(status, text="k3y"))
        )
    assert str(error.value) == code


def test_fetch_ag_ve_json_hatasi() -> None:
    def boom(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("k3y baglanamadi")

    with pytest.raises(FxLiveUnavailable) as network:
        fx_live.fetch_latest("USD", ["TRY"], "k3y", client(boom))
    assert str(network.value) == "live_network"
    with pytest.raises(FxLiveUnavailable) as bad_json:
        fx_live.fetch_latest("USD", ["TRY"], "k3y", client(lambda r: httpx.Response(200, text="x")))
    assert str(bad_json.value) == "live_json"


@pytest.fixture
def owner():  # type: ignore[no-untyped-def]
    try:
        conn = psycopg.connect(database_url("DATABASE_URL_OWNER"), autocommit=True)
    except (psycopg.OperationalError, RuntimeError) as error:  # pragma: no cover
        pytest.skip(f"yerel veritabani yok: {error}")
    try:
        conn.execute("DELETE FROM fx_rate_live WHERE base = 'ZZT'")
        yield conn
    finally:
        conn.execute("DELETE FROM fx_rate_live WHERE base = 'ZZT'")
        conn.close()


def test_store_ayni_effective_at_tekrar_yazilmaz(owner) -> None:  # type: ignore[no-untyped-def]
    item = LiveRate("ZZT", "TRY", Decimal("1.5"), NOW, "open", False)
    assert fx_live.store(owner, [item]) == 1
    assert fx_live.store(owner, [item]) == 0  # hafta sonu ayni deger: yeni satir yok
    newer = LiveRate("ZZT", "TRY", Decimal("1.6"), NOW + timedelta(minutes=15), "open", False)
    assert fx_live.store(owner, [newer]) == 1


def test_referanslar_taze_degilse_alinmaz(owner) -> None:  # type: ignore[no-untyped-def]
    old = LiveRate("ZZT", "TRY", Decimal("1.5"), NOW - timedelta(hours=7), "open", False)
    fresh = LiveRate("ZZT", "TRY", Decimal("1.7"), NOW - timedelta(hours=1), "open", False)
    fx_live.store(owner, [old, fresh])
    refs = fx_live.load_references(owner, [("ZZT", "TRY")], NOW)
    assert refs[("ZZT", "TRY")] == [Decimal("1.7")]
