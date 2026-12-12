"""Kaynaktan bagimsiz, kategori farkindaligi olan ozellik normalizasyonu (karar 0293).

Bolum 1: DB'siz, kayitli 31 urunluk gercek Trendyol ozellik satirlari uzerinde. ONEMLI SINIR: esleme
tablosu bu 31 urun gelistirilirken yazildi (gelistirme kumesi); toplam sayilar regresyon kilididir,
bagimsiz dogrulama DEGILDIR. Bolum 2: gercek PostgreSQL (0144) yazma/geri alma.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from test_classify_source_id import (  # noqa: F401  (fixture ve yardimcilar)
    _owner,
    _product,
    _second_run,
    world,
)

from attributes import normalize as norm
from attributes import store, values, vocab

FIXTURE = Path(__file__).parent / "fixtures" / "trendyol_attributes_sample.tsv"

VOC = vocab.load_vocab()
MAP = vocab.load_map("trendyol", VOC)


def _attr(key_id: int, value: str, name: str = "x") -> dict:
    return {"keyId": key_id, "keyName": name, "valueName": value}


def _run(attrs: list[dict], path: str, **kwargs: bool) -> norm.Result:
    return norm.normalize_attributes(attrs, path, VOC, MAP, **kwargs)


def _by_key(result: norm.Result) -> dict[str, values.Value]:
    return {r.key: r.value for r in result.rows}


# --- Sozluk ve esleme butunlugu -------------------------------------------------------------


def test_sozluk_ve_esleme_tutarlidir() -> None:
    assert len(VOC) >= 80
    for rows in MAP.values():
        for row in rows:
            assert row.key is None or row.key in VOC
            assert (row.state == "inceleme") == (row.key is None)


def test_kanonik_anahtarlar_kaynaktan_bagimsizdir() -> None:
    text = (vocab.DATA / "attribute_vocab.tsv").read_text(encoding="utf-8").lower()
    assert "trendyol" not in text
    # Kaynak kimlikleri yalniz kaynak esleme dosyasinda yasar.
    assert all(spec.key.islower() for spec in VOC.values())


def test_gecersiz_esleme_reddedilir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    bad = tmp_path / "x_attribute_map.tsv"
    bad.write_text(
        "key_id\tkey_name\tscope\tcanonical_key\tstate\tnote\n1\tA\t\tyok_anahtar\tonayli\t\n"
    )
    monkeypatch.setattr(vocab, "DATA", tmp_path)
    with pytest.raises(vocab.VocabError):
        vocab.load_map("x", VOC)


# --- Deger ayristirma -------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "unit", "number", "number_max", "bound"),
    [
        ("15,6 inç", "inch", 15.6, None, None),
        ("23.8 inç", "inch", 23.8, None, None),
        ("6 - 8 inç", "inch", 6, 8, None),
        ("6.5'' - 7''", "inch", 6.5, 7, None),
        ("16 GB", "gb", 16, None, None),
        ("1 TB", "gb", 1000, None, None),
        ("4 GB ve altı", "gb", 4, None, "max"),
        ("1000 ml ve üzeri", "ml", 1000, None, "min"),
        ("220 - 240 V", "v", 220, 240, None),
        ("50 Hz / 60 Hz", "hz", 50, 60, None),
        ("0 - 250 Watt", "w", 0, 250, None),
        ("115W", "w", 115, None, None),
        ("2 Yıl", "months", 24, None, None),
        ("4-6 Saat", "min", 240, 360, None),
        ("11 - 13 L", "l", 11, 13, None),
        ("5000-6000 mAh", "mah", 5000, 6000, None),
        ("20 MP ve üstü", "mp", 20, None, "min"),
        ("2 - 4 kg", "kg", 2, 4, None),
        ("31 Dba - 40 Dba", "db", 31, 40, None),
        ("600 d/dk", "rpm", 600, None, None),
    ],
)
def test_sayi_ayristirma(
    raw: str, unit: str, number: float, number_max: float | None, bound: str | None
) -> None:
    got = values.parse_number(raw, unit, bare_ok=False)
    assert isinstance(got, values.Value), got
    assert (got.number, got.number_max, got.bound, got.unit) == (number, number_max, bound, unit)


@pytest.mark.parametrize(
    ("raw", "unit", "bare", "number", "bound"),
    [
        ("12+", "count", True, 12, "min"),
        ("+5", "ghz", True, 5, "min"),
        ("2.5", "ghz", True, 2.5, None),
    ],
)
def test_birimsiz_sayi_yalniz_izinli_anahtarda(
    raw: str, unit: str, bare: bool, number: float, bound: str | None
) -> None:
    got = values.parse_number(raw, unit, bare_ok=bare)
    assert isinstance(got, values.Value) and (got.number, got.bound) == (number, bound)
    assert values.parse_number(raw, unit, bare_ok=False) == values.Failure("unit_missing")


def test_birim_korumasi_ve_cozulemeyen_degerler() -> None:
    assert values.parse_number("16 GB", "l") == values.Failure("unit_mismatch")
    assert values.parse_number("Paylaşımlı", "gb") == values.Failure("unparsed")
    assert values.parse_number("1 2 3", "gb") == values.Failure("unparsed")
    assert values.parse_value("cpu_generation", "number", "count", True, "Belirtilmemiş") == (
        values.Failure("unspecified")
    )


def test_mantiksal_enum_ve_liste() -> None:
    assert values.parse_boolean("Var") == values.Value(boolean=True)
    assert values.parse_boolean("Yok") == values.Value(boolean=False)
    assert values.parse_boolean("Belki") == values.Failure("unparsed")
    assert values.parse_enum("color", "Çok Renkli") == values.Value(text="cok-renkli")
    assert values.parse_enum("color", "Silver") == values.Value(text="gumus")
    assert values.parse_enum("os", "Free Dos (İşletim Sistemi Yok)") == values.Value(text="freedos")
    assert values.parse_enum("origin_country", "tr") == values.Value(text="TR")
    assert values.parse_list("connectivity", "USB – Bluetooth – HDMI – Type-C") == values.Value(
        tokens=("usb", "bluetooth", "hdmi", "usb-c")
    )
    assert values.parse_text("resolution", "1920 x 1080") == values.Value(text="1920x1080")
    assert values.parse_text("material_composition", "%100 Pamuk") == values.Value(
        text="100% pamuk"
    )


# --- Kategori farkindaligi ----------------------------------------------------------------------


def test_ayni_anahtar_kategoriye_gore_farkli_karar_verir() -> None:
    bag = _run([_attr(184, "16-45 L")], "Aksesuar > Çanta > Sırt Çantası")
    assert _by_key(bag)["capacity_l"].number_max == 45
    fridge = _run([_attr(184, "11 - 13 L")], "Elektronik > Beyaz Eşya & İklimlendirme > Beyaz Eşya")
    assert _by_key(fridge)["capacity_l"].number == 11
    # Bilgisayarda GB/TB: RAM mi depolama mi belli degil -> karar yok, yazilmaz.
    pc = _run([_attr(184, "4 TB")], "Elektronik > Bilgisayar Grubu > Bilgisayarlar")
    assert pc.rows == [] and pc.outcomes[0].status == norm.UNDECIDED
    # Kapsami olmayan kategoride satir yok.
    other = _run([_attr(184, "5 L")], "Kozmetik & Kişisel Bakım > Parfüm")
    assert other.rows == [] and other.outcomes[0].status == norm.OUT_OF_SCOPE


def test_birim_korumasi_kategori_eslesmesini_korur() -> None:
    wrong = _run([_attr(184, "16 GB")], "Elektronik > Beyaz Eşya & İklimlendirme > Beyaz Eşya")
    assert wrong.rows == [] and wrong.outcomes[0].status == "unit_mismatch"


def test_oneri_yazilmaz_simulasyonda_yazilir() -> None:
    path = "Giyim > Elbise"
    attrs = [_attr(14, "%100 Pamuk")]  # Materyal: `oneri`
    today = _run(attrs, path)
    assert today.rows == [] and today.outcomes[0].status == norm.PROPOSED
    assumed = _run(attrs, path, assume_proposed=True)
    assert _by_key(assumed)["material"].text == "100% pamuk"


def test_oncelik_celiski_ve_tutarlilik() -> None:
    path = "Elektronik > Telefon > Akıllı Cep Telefonu"
    # Kesin deger (226) kazanir; aralik kovasi (686) icindeyse tutarli, disindaysa celiski.
    ok = _run([_attr(226, "5000"), _attr(686, "4500-5000 mAh")], path)
    assert _by_key(ok)["battery_mah"].number == 5000
    assert [o.status for o in ok.outcomes].count(norm.CONSISTENT) == 1
    bad = _run([_attr(226, "5000"), _attr(686, "6000-7000 mAh")], path)
    assert [o.status for o in bad.outcomes].count(norm.CONFLICT) == 1
    same = _run([_attr(232, "16 GB"), _attr(523, "16 GB")], path)
    assert [o.status for o in same.outcomes].count(norm.DUPLICATE) == 1


# --- Gercek 31 urun: regresyon kilidi ---------------------------------------------------------


def _fixture_results(**kwargs: bool) -> list[norm.Result]:
    return [
        norm.normalize_attributes(attrs, " > ".join(path), VOC, MAP, **kwargs)
        for _ext, path, attrs in store.read_fixture(FIXTURE)
    ]


def test_gercek_ornekte_kapsam_ve_hata_yok() -> None:
    results = _fixture_results()
    assert len(results) == 31
    total = sum(sum(r.status_counts().values()) for r in results)
    counts = sum((r.status_counts() for r in results), norm.Counter())  # type: ignore[attr-defined]
    assert total == 607
    # Yazilabilir satirlar; birim uyumsuzlugu, birimsiz deger ve celiski YOK.
    assert counts[norm.OK] == 416
    assert counts["unit_mismatch"] == counts["unit_missing"] == counts[norm.CONFLICT] == 0
    assert counts[norm.UNDECIDED] == 40 and counts[norm.PROPOSED] == 15
    assert counts[norm.UNMAPPED] == 118  # uzun kuyruk: raporlanir, tahmin edilmez
    assert counts["unparsed"] == 1  # "Paylasimli" (ekran karti bellegi sayi degil)


def test_gercek_ornekte_yazilan_degerler_sozluge_uyar() -> None:
    for result in _fixture_results():
        keys = [r.key for r in result.rows]
        assert len(keys) == len(set(keys))  # urun basina anahtar tek satir
        for row in result.rows:
            spec = VOC[row.key]
            v = row.value
            if spec.type == "number":
                assert v.number is not None and v.unit == spec.unit
            elif spec.type == "boolean":
                assert v.boolean is not None
            elif spec.type == "list":
                assert v.tokens
            else:
                assert v.text


def test_gercek_ornekte_bilinen_degerler() -> None:
    wanted = {
        ("storage_gb", 4000.0),
        ("storage_gb", 512.0),
        ("ram_gb", 48.0),
        ("screen_size_inch", 15.6),
        ("warranty_months", 24.0),
        ("voltage_v", 220.0),
        ("refresh_rate_hz", 165.0),
    }
    found = {
        (r.key, r.value.number)
        for result in _fixture_results()
        for r in result.rows
        if r.value.number
    }
    assert wanted <= found


# --- DB: yazma, tekrar kosu, bayat silme, geri alma, sinir (0144) -------------------------------


def _snapshot_with_attrs(
    ctx: dict[str, object],
    ext: str,
    path: list[str],
    attrs: list[dict],
    *,
    run_id: int | None = None,
) -> int:
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            """INSERT INTO source_product_snapshot
                   (run_id, source, external_id, observed_at, extractor_version, rule_version,
                    content_hash, category_name_path, attributes)
               VALUES (%s, 'trendyol', %s, now(), 1, 1, repeat('b', 64), %s, %s::jsonb)
               RETURNING id""",
            (run_id or ctx["run_id"], ext, path, json.dumps(attrs)),
        )
        return int(cur.fetchone()[0])  # type: ignore[index]


def _rows(product_id: int) -> dict[str, tuple]:
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            """SELECT attribute_key, value_text, value_number, value_number_max, bound, unit,
                      value_bool, value_tokens, normalizer_version, map_version
                 FROM product_attribute WHERE product_id = %s""",
            (product_id,),
        )
        return {r[0]: r[1:] for r in cur.fetchall()}


def _apply_db(**kwargs: object) -> store.ApplyCounts:
    with _owner() as conn:
        return store.apply_attributes(conn, merchant_slug="trendyol", **kwargs)  # type: ignore[arg-type]


@pytest.mark.integration
def test_yazma_idempotent_bayat_silme_ve_geri_alma(world) -> None:  # noqa: F811
    pid, ext = _product(world, "attr-a")
    path = ["Elektronik", "Bilgisayar Grubu", "Bilgisayarlar"]
    snap1 = _snapshot_with_attrs(
        world,
        ext,
        path,
        [
            _attr(232, "16 GB", "Ram"),
            _attr(249, "1 TB", "SSD"),
            _attr(348, "Siyah", "Renk"),
            _attr(210, "Var", "Dokunmatik"),
            _attr(83, "USB – Bluetooth", "Bağlantılar"),
            _attr(14, "Çelik", "Materyal"),  # oneri: yazilmaz
            _attr(184, "4 TB", "Kapasite"),  # bu kategoride karar yok: yazilmaz
            _attr(99999, "x", "Bilinmeyen"),  # esleme yok: yazilmaz
        ],
    )
    first = _apply_db(after_id=snap1 - 1, limit=1)
    assert first.snapshots == first.products == 1 and first.unbound == 0 and first.written == 5
    rows = _rows(pid)
    assert set(rows) == {"ram_gb", "storage_gb", "color", "touchscreen", "connectivity"}
    assert rows["ram_gb"][1] == 16 and rows["ram_gb"][4] == "gb"
    assert rows["storage_gb"][1] == 1000
    assert rows["color"][0] == "siyah"
    assert rows["touchscreen"][5] is True
    assert rows["connectivity"][6] == ["usb", "bluetooth"]
    assert rows["ram_gb"][7] == vocab.NORMALIZER_VERSION
    # Ayni kosu tekrarlaninca degisen satir olmaz.
    again = _apply_db(after_id=snap1 - 1, limit=1)
    assert again.written == 0 and again.deleted_stale == 0
    # Kaynak bir ozelligi artik vermiyorsa bayat satir silinir.
    _snapshot_with_attrs(world, ext, path, [_attr(232, "32 GB", "Ram")], run_id=_second_run(world))
    third = _apply_db(after_id=snap1 - 1, limit=1)
    assert third.written == 1 and third.deleted_stale == 4
    assert set(_rows(pid)) == {"ram_gb"} and _rows(pid)["ram_gb"][1] == 32
    # Geri alma yalniz o surumun satirlarini siler.
    with _owner() as conn:
        assert store.undo_attributes(conn, normalizer_version=vocab.NORMALIZER_VERSION) >= 1
    assert _rows(pid) == {}


@pytest.mark.integration
def test_limit_toplu_yazmayi_engeller_ve_yalniz_trendyol(world) -> None:  # noqa: F811
    first, ext1 = _product(world, "attr-limit-1")
    second, ext2 = _product(world, "attr-limit-2")
    snaps = [
        _snapshot_with_attrs(world, ext, ["Giyim", "Elbise"], [_attr(348, "Beyaz", "Renk")])
        for ext in (ext1, ext2)
    ]
    counts = _apply_db(after_id=snaps[0] - 1, limit=1)
    assert counts.products == 1 and _rows(first) and not _rows(second)
    with _owner() as conn, pytest.raises(ValueError):
        store.apply_attributes(conn, merchant_slug="aliexpress")
    with _owner() as conn, pytest.raises(ValueError):
        store.apply_attributes(conn, merchant_slug="trendyol", limit=0)


@pytest.mark.integration
def test_yanlis_kimlige_baglanmaz(world) -> None:  # noqa: F811
    """Yalniz kaynak teklifi o kimlik olan urun yazilir; ilk-teklif yedegi ya da baska magaza yok."""
    linked, ext1 = _product(world, "attr-bind-ok")
    orphan, ext2 = _product(world, "attr-bind-orphan")
    # `orphan`: kaynak teklif bagi yok (yalniz offer.product_id baglanti) -> yazilmamali.
    with _owner() as conn, conn.cursor() as cur:
        cur.execute("UPDATE product SET source_offer_id = NULL WHERE id = %s", (orphan,))
        cur.execute("UPDATE offer SET product_id = %s WHERE external_id = %s", (orphan, ext2))
    snaps = [
        _snapshot_with_attrs(world, ext1, ["Giyim", "Elbise"], [_attr(348, "Siyah", "Renk")]),
        _snapshot_with_attrs(world, ext2, ["Giyim", "Elbise"], [_attr(348, "Beyaz", "Renk")]),
        # Hic urunu olmayan kimlik.
        _snapshot_with_attrs(
            world, "sid-test-attr-nobody", ["Giyim", "Elbise"], [_attr(348, "Mavi", "Renk")]
        ),
    ]
    counts = _apply_db(after_id=snaps[0] - 1, limit=3)
    assert (counts.snapshots, counts.products, counts.unbound) == (3, 1, 2)
    assert set(_rows(linked)) == {"color"} and _rows(orphan) == {}


@pytest.mark.integration
def test_geri_alma_baska_surume_ve_baska_kaynaga_dokunmaz(world) -> None:  # noqa: F811
    pid, ext = _product(world, "attr-undo")
    snap = _snapshot_with_attrs(world, ext, ["Giyim", "Elbise"], [_attr(348, "Siyah", "Renk")])
    _apply_db(after_id=snap - 1, limit=1)
    insert = """INSERT INTO product_attribute (product_id, attribute_key, source, source_key_id,
                    source_key_name, source_value, value_text, map_version, normalizer_version,
                    observed_at)
                VALUES (%s, %s, %s, 1, 'k', 'v', 'v', 1, %s, now())"""
    with _owner() as conn, conn.cursor() as cur:
        # Baska bir kaynagin ve baska surumun satiri: geri alma dokunmamali.
        cur.execute(insert, (pid, "season", "otherstore", vocab.NORMALIZER_VERSION))
        cur.execute(insert, (pid, "pattern", "trendyol", 99))
    with _owner() as conn:
        removed = store.undo_attributes(conn, normalizer_version=vocab.NORMALIZER_VERSION)
    assert removed >= 1
    assert set(_rows(pid)) == {"season", "pattern"}
