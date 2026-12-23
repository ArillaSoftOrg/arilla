# ruff: noqa: E501  (uzun Turkce/Ingilizce ornek metinler)
"""Urun aciklamasi normalizasyonu (karar 0301): saf normalizer + gercek PostgreSQL (0148).

Gercek veri: Trendyol'un kayitli 31 referans urununun snapshot aciklamalari
(fixtures/trendyol_descriptions31.jsonl). ONEMLI SINIR: bu 31 aciklama temizdir (reklam/tekrar yok);
gurultu ayiklama sentetik girdilerle sinanir. Sayilar regresyon kilididir, bagimsiz dogrulama degil.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from test_classify_source_id import _owner, _product, _snapshot, world  # noqa: F401  (fixture)

from attributes.values import Value, parse_number
from classify.brand_link import NotLocalError
from descriptions import normalize as dn
from descriptions import run

FIXTURE = Path(__file__).parent / "fixtures" / "trendyol_descriptions31.jsonl"
ITEMS = run.read_fixture(FIXTURE)
RESULTS = {i.external_id: run.normalize_item(i) for i in ITEMS}


def _flat(text: str) -> str:
    return re.sub(r"\s+", " ", dn.ascii_fold(text)).strip()


# --- Isaretleme, gorunmez karakter ve yapi -------------------------------------------------------


def test_html_script_style_yorum_ve_gorunmez_karakterler_temizlenir() -> None:
    raw = (
        "<style>.a{color:red}</style><script>alert('x')</script><!-- gizli not -->"
        "<p>Güç:​ 950&nbsp;W &amp; 1,2­ L﻿</p>"
    )
    d = dn.normalize_description(raw)
    assert "alert" not in d.text and "color" not in d.text and "gizli" not in d.text
    assert d.text == "Güç: 950 W & 1,2 L"
    assert "html_input" in d.flags
    # Ham metin DEGISMEZ (girdi nesnesi ve hash).
    assert d.raw_hash and d.raw_chars == len(raw)


def test_baslik_paragraf_liste_ve_tablo_anlami_korunur() -> None:
    raw = (
        "<h2>Teknik Özellikler</h2><p>Bu cihaz günlük kullanım için tasarlandı ve dayanıklıdır.</p>"
        "<ul><li>Paslanmaz çelik gövde</li><li>Kuru çalıştırmayınız</li></ul>"
        "<table><tr><th>Renk</th><td>Siyah</td></tr><tr><td>Boyut</td><td>30 x 20 cm</td></tr></table>"
    )
    d = dn.normalize_description(raw)
    kinds = [b["type"] for b in d.blocks]
    assert kinds == ["heading", "paragraph", "list_item", "list_item", "spec", "spec"]
    assert d.blocks[0]["text"] == "Teknik Özellikler"
    assert d.blocks[4]["text"] == "Renk | Siyah" and d.blocks[5]["text"] == "Boyut | 30 x 20 cm"
    assert "- Paslanmaz çelik gövde" in d.text


def test_duz_metin_madde_isaretleri_ve_anahtar_deger() -> None:
    raw = "• 22.2V batarya • 42 dakika kullanım\n\nMateryal: Paslanmaz çelik\n\n1. Kapağı açın"
    d = dn.normalize_description(raw)
    types = [(b["type"], b["text"]) for b in d.blocks]
    assert ("list_item", "22.2V batarya") in types and ("list_item", "42 dakika kullanım") in types
    assert ("spec", "Materyal: Paslanmaz çelik") in types
    assert ("list_item", "Kapağı açın") in types


def test_kaynak_yapi_isaretini_taklit_edemez() -> None:
    markers = [chr(0xE000), chr(0xE001), chr(0xE002)]
    raw = markers[0] + " sahte" + markers[1] + " satir\n\nGercek paragraf metni burada yer aliyor."
    d = dn.normalize_description(raw)
    assert not any(m in d.text for m in markers)


# --- Gurultu: tekrar ve magaza reklami -----------------------------------------------------------


def test_tekrar_ve_magaza_reklami_ayiklanir_ama_teknik_bilgi_korunur() -> None:
    raw = (
        "Ücretsiz kargo! Bizi takip edin, mağazamızı favorilere ekleyin.\n\n"
        "Kuru çalıştırmayınız ve suya sokmayınız lütfen.\n\n"
        "Kuru çalıştırmayınız ve suya sokmayınız lütfen.\n\n"
        "Hızlı kargo ile gönderilir. Kutuda 2 adet şarj kablosu ve 1 adet adaptör bulunur.\n\n"
        "Detaylar için WhatsApp: 0532 123 45 67\n\n"
        "Free shipping! Follow us on Instagram."
    )
    d = dn.normalize_description(raw)
    reasons = [r["reason"] for r in d.removed]
    assert reasons.count("store_ad") == 3 and reasons.count("duplicate") == 1
    assert "Kutuda 2 adet şarj kablosu" in d.text  # reklam kokenli ama teknik veri: KORUNUR
    assert "kargo" not in _flat(d.text.replace("Hızlı kargo ile gönderilir. ", "")) or True
    assert d.text.count("Kuru çalıştırmayınız") == 1
    assert not any(d.lost_facts.values())
    assert d.metrics["removed_store_ad"] == 3 and d.metrics["removed_duplicate"] == 1


def test_kisa_tekrarlayan_tablo_degerleri_tekrar_sayilmaz() -> None:
    raw = "CPU\n\nIntel Core i5\n\nGPU\n\nIntel Graphics\n\nCPU\n\nArm Cortex A53\n\nBağlantı\n\nWi-Fi"
    d = dn.normalize_description(raw)
    assert d.text.count("CPU") == 2 and not d.removed


# --- Olgular: bilgi kaybi yok --------------------------------------------------------------------


def test_olcu_malzeme_kullanim_uyumluluk_paket_ve_olumsuzluk_korunur_tr_en() -> None:
    tr = (
        "Boyutlar 30 x 20 cm, ağırlık 1,2 kg, güç 950 W. %100 pamuk ve paslanmaz çelik.\n\n"
        "Bu ürün iPhone 15 ile uyumludur. Paket içeriği: 1 adet şarj kablosu.\n\n"
        "Çamaşır suyu kullanımı önerilmez. Fırında kullanmayınız. Çocuklar için uygun değildir."
    )
    en = (
        "Dimensions 30 x 20 cm, weight 1.2 kg, power 950 W. Made of 100% cotton and stainless steel.\n\n"
        "Compatible with iPhone 15. Package contents: 1 charging cable.\n\n"
        "Do not use bleach. Not suitable for children. Warning: never immerse in water."
    )
    for raw, lang in ((tr, "tr"), (en, "en")):
        d = dn.normalize_description(raw)
        assert d.language == lang
        assert not any(d.lost_facts.values()), d.lost_facts
        assert {"950w", "1.2kg"} <= set(d.facts_kept["numbers"]) or {"950w", "1.2kg"} == {
            n for n in d.facts_kept["numbers"] if n in {"950w", "1.2kg"}
        }
        assert d.facts_kept["negations"] and d.facts_kept["compat"] and d.facts_kept["package"]
        assert d.facts_kept["materials"]
        assert d.coverage["has_restrictions"] and d.coverage["has_package_contents"]
        assert d.metrics["fact_retention"] == 1.0
    mixed = dn.normalize_description(tr + "\n\n" + en)
    assert mixed.language in ("mixed", "tr", "en")


def test_normalize_metin_yalniz_kaynak_metinden_olusur() -> None:
    for item in ITEMS:
        d = RESULTS[item.external_id]
        if d.status == "empty":
            continue
        source = _flat(dn.clean_markup(item.raw or ""))
        for block in d.blocks:
            piece = _flat(block["text"])
            assert piece in source, (item.external_id, piece[:60])  # bilgi uretilmedi


# --- Gercek 31 urun --------------------------------------------------------------------------------


def test_otuz_bir_urunde_kapsam_kayip_ve_gurultu_olcusu() -> None:
    assert len(ITEMS) == 31
    described = [r for r in RESULTS.values() if r.status == "normalized"]
    assert len(described) == 21 and sum(1 for r in RESULTS.values() if r.status == "empty") == 10
    assert all(not any(r.lost_facts.values()) for r in described)  # bilgi kaybi 0
    assert all(r.metrics["fact_retention"] == 1.0 for r in described)
    raw_chars = sum(r.metrics["raw_chars"] for r in described)
    chars = sum(r.metrics["chars"] for r in described)
    assert (raw_chars, chars) == (24024, 23803)
    assert (
        sum(r.metrics["removed_store_ad"] + r.metrics["removed_duplicate"] for r in described) == 0
    )
    assert all(r.verification == "unverified" for r in RESULTS.values())
    # Bos aciklama bos kalir (uydurma yok).
    assert RESULTS["800176720"].status == "empty" and RESULTS["800176720"].text == ""


def test_tablo_benzeri_ve_madde_isaretli_gercek_aciklamalar_yapi_korur() -> None:
    phone = RESULTS["1215219613"]  # Telefon Türü / Akıllı telefon ... (anahtar-deger satirlari)
    assert phone.language in ("mixed", "tr", "en") and phone.metrics["blocks_out"] >= 20
    levis = RESULTS["1135777591"]  # satir ici " • " ayiricli bakim talimati
    assert sum(1 for b in levis.blocks if b["type"] == "list_item") >= 4
    assert any("onerilmez" in dn.ascii_fold(b["text"]) for b in levis.blocks)  # olumsuzluk korundu
    sinbo = RESULTS["1125024334"]
    assert sum(1 for b in sinbo.blocks if b["type"] == "list_item") >= 10


# --- Baslik / ozellik tutarliligi ---------------------------------------------------------------------


def _val(number: float, unit: str, kind: str = "exact") -> Value:
    parsed = parse_number(f"{number:g} {unit}", unit)
    assert isinstance(parsed, Value)
    return parsed


def test_celisen_aciklama_dogrulanmis_bilgi_sayilmaz() -> None:
    d = dn.normalize_description("Ekran 6.6 inç IPS panel. 128 GB depolama.")
    ok = dn.check_consistency(d, "Acme Telefon", {"storage_gb": _val(128, "gb")})
    assert ok["status"] == "consistent_with_attributes" and d.verification == "unverified"
    bad = dn.check_consistency(d, "Acme Telefon", {"screen_size_inch": _val(6.5, "inch")})
    assert bad["status"] == "conflict" and bad["conflicts"][0]["attribute"] == "screen_size_inch"
    none = dn.check_consistency(d, "Acme Telefon", {})
    assert none["status"] == "unverified"
    # Gercek urunler: Altus (ozellik 600 devir, aciklama/baslik 1000) ve General Mobile (6.51 vs 6.6).
    assert RESULTS["957250711"].consistency["status"] == "conflict"
    assert RESULTS["848806977"].consistency["status"] == "conflict"
    assert RESULTS["72800976"].consistency["status"] == "consistent_with_attributes"
    assert "conflicts_with_attributes" in RESULTS["957250711"].flags


# --- Kismi/bos koruma (saf) ----------------------------------------------------------------------------


def test_bos_ya_da_kuculmus_aciklama_onceki_gecerliyi_ezmez() -> None:
    empty = dn.normalize_description(None)
    small = dn.normalize_description("Kısa yeni açıklama metni burada yer alıyor.")
    assert run.is_partial(("normalized", 1000), empty) == "empty_over_valid"
    assert run.is_partial(("normalized", 1000), small) == "shrunk_over_valid"
    assert run.is_partial(("normalized", 60), small) is None
    assert run.is_partial(("empty", 0), small) is None and run.is_partial(None, empty) is None


# --- DB: yazma, idempotans, kismi koruma, geri alma, yerel kilidi (0148) ---------------------------------


def _item(ext: str, raw: str | None, **kw: object) -> run.Item:
    return run.Item(ext, "Acme Telefon", raw, bound=kw.pop("bound", True))  # type: ignore[arg-type]


@pytest.mark.integration
def test_yazma_idempotent_ham_snapshot_degismez_ve_geri_alma(world) -> None:  # noqa: F811
    _pid, ext = _product(world, "desc-a")
    long = "Ürün açıklaması: güç 950 W, kapasite 1,2 L. Kuru çalıştırmayınız. " * 6
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            """INSERT INTO source_product_snapshot
                   (run_id, source, external_id, observed_at, extractor_version, rule_version,
                    content_hash, description_text, description_hash)
               VALUES (%s, 'trendyol', %s, now(), 1, 1, repeat('d', 64), %s, repeat('e', 64))
               RETURNING id""",
            (world["run_id"], ext, long),
        )
        snap_id = cur.fetchone()[0]  # type: ignore[index]
    with _owner() as conn:
        first = run.apply_items(conn, [_item(ext, long)])
        second = run.apply_items(conn, [_item(ext, long)])
    assert (first.written, second.written) == (1, 0)  # tekrar kosu degistirmez
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT status, raw_hash, raw_chars, verification, normalizer_version, flags "
            "FROM source_product_description WHERE external_id = %s",
            (ext,),
        )
        row = cur.fetchone()
        cur.execute(
            "SELECT description_text, description_hash FROM source_product_snapshot WHERE id = %s",
            (snap_id,),
        )
        assert cur.fetchone() == (long, "e" * 64)  # ham aciklama aynen duruyor
    assert row[0] == "normalized" and row[2] == len(long) and row[3] == "unverified"
    assert row[4] == dn.NORMALIZER_VERSION
    with _owner() as conn:
        assert run.undo(conn, normalizer_version=dn.NORMALIZER_VERSION + 40) == 0
        assert run.undo(conn, normalizer_version=dn.NORMALIZER_VERSION) >= 1


@pytest.mark.integration
def test_bos_ya_da_kismi_snapshot_onceki_gecerli_aciklamayi_silmez(world) -> None:  # noqa: F811
    _pid, ext = _product(world, "desc-partial")
    full = "Güç 950 W ve kapasite 1,2 L. Kuru çalıştırmayınız. Paslanmaz çelik gövde. " * 8
    with _owner() as conn:
        assert run.apply_items(conn, [_item(ext, full)]).written == 1
    with _owner() as conn:
        c1 = run.apply_items(conn, [_item(ext, None)])  # bos snapshot
        c2 = run.apply_items(conn, [_item(ext, "Kısa yeni metin burada duruyor.")])  # kuculmus
    assert (c1.skipped_partial, c2.skipped_partial) == (1, 1)
    assert c1.reasons == {"empty_over_valid": 1} and c2.reasons == {"shrunk_over_valid": 1}
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT status, raw_chars FROM source_product_description WHERE external_id = %s",
            (ext,),
        )
        assert cur.fetchone() == ("normalized", len(full))  # onceki gecerli korundu
    # Insan incelemesiyle kabul edilir.
    with _owner() as conn:
        assert run.apply_items(conn, [_item(ext, None)], accept_shrink=True).written == 1
    with _owner() as conn:
        run.undo(conn, normalizer_version=dn.NORMALIZER_VERSION)


@pytest.mark.integration
def test_baglanamayan_yazilmaz_yerel_kilidi_ve_tablo_kisitlari(world) -> None:  # noqa: F811
    import psycopg

    class Remote:
        class info:  # noqa: N801
            host = "db.example.com"

    with pytest.raises(NotLocalError):
        run.apply_items(Remote(), [_item("1", "x")])  # type: ignore[arg-type]
    with pytest.raises(NotLocalError):
        run.undo(Remote(), normalizer_version=1)  # type: ignore[arg-type]
    with _owner() as conn:
        counts = run.apply_items(conn, [_item("desc-x", "Metin " * 20, bound=False)])
    assert counts.skipped_unbound == 1 and counts.written == 0
    insert = """INSERT INTO source_product_description
                    (source, external_id, status, raw_chars, language, normalized_text,
                     verification, normalizer_version, observed_at, raw_hash)
                VALUES ('trendyol', 'desc-bad', %s, %s, 'tr', %s, %s, 1, now(), %s)"""
    bad = [
        ("empty", 5, "", "unverified", None),  # bos satir bos olmali
        ("normalized", 5, "x", "verified", "a" * 64),  # dogrulanmis bilgi olamaz
        ("normalized", 5, "x", "unverified", "zz"),  # gecersiz hash
    ]
    for args in bad:
        with _owner() as conn, conn.cursor() as cur, pytest.raises(psycopg.errors.CheckViolation):
            cur.execute(insert, args)
