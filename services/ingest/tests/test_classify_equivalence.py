"""Trendyol esdeger tablosu ve cinsiyet duyarli kaynak kategori kaniti (karar 0289).

Iki bolum: (1) DB'siz, kayitli veriyle tablo dogrulugu; (2) gercek 3.867'lik ag uzerinde cozum,
30 urunluk kayitli ornek ve onay akisi. ONEMLI SINIR: esdeger tablosu bu 30 urun gelistirilirken
yazildi (gelistirme kumesi); asagidaki "30/30 uyumlu" bagimsiz dogrulama DEGIL, regresyon kilididir.
"""

from __future__ import annotations

import csv
import json
from collections import Counter
from dataclasses import replace
from pathlib import Path

import psycopg
import pytest
from test_classify_source_id import (  # noqa: F401  (fixture ve yardimcilar)
    _apply,
    _category_of,
    _owner,
    _product,
    _snapshot,
    world,
)

from classify import parent_apply as pa
from classify import scope as scope_mod
from classify import source_id as sid
from db.connection import database_url

ROOT = Path(__file__).resolve().parents[3]
FIXTURE = Path(__file__).parent / "fixtures" / "trendyol_sample30.tsv"


def _tree() -> list[dict]:
    data = json.loads(
        (ROOT / "docs/reference/trendyol/product-categories.parsed.json").read_text("utf-8")
    )
    return data if isinstance(data, list) else data["categories"]


def _baseline() -> set[str]:
    lines = (ROOT / "docs/reference/categories/manicepte-baseline-158.tsv").read_text("utf-8")
    return {ln.split("\t")[0] for ln in lines.splitlines()[1:] if ln.strip()}


# ----------------------------- 1. tablo dogrulugu (DB yok) -----------------------------


def test_esdeger_tablosu_gercek_agaca_ve_mevcut_dugumlere_baglidir() -> None:
    rows = sid.load_equivalences()
    tree = {n["id"]: n for n in _tree()}
    base = _baseline()
    for ext_id, row in rows.items():
        node = tree[ext_id]  # kimlik agacta var
        assert node["pathText"] == row.path, f"yol uyusmuyor: {ext_id}"
        for target in (row.target, row.female, row.male, row.child):
            # Yeni kategori YOK: hedefler entegrasyon oncesi 158 dugumden biridir.
            assert target is None or target in base, f"hedef mevcut dugum degil: {target}"
        if row.state == "inceleme":
            assert not any((row.target, row.female, row.male, row.child))
    assert sid.MAP_VERSION == 2


def test_tum_ikinci_seviye_dugumler_kararlidir_ve_insan_onayi_olmadan_yazilmaz() -> None:
    rows = sid.load_equivalences()
    depth2 = [n["id"] for n in _tree() if n["depth"] == 2]
    assert [i for i in depth2 if i not in rows] == []
    # 12 Aralik 2026 insan onayi: yalniz same | broader | branch satirlari `onayli`dir;
    # belirsiz (ambiguous) ve incelemedeki satirlar ASLA yazilabilir olmaz.
    for row in rows.values():
        if row.relation in ("same", "broader", "branch"):
            assert row.state == "onayli", row.path
        else:
            assert row.state != "onayli", row.path


def test_elektrikli_ev_aletleri_ve_beyaz_esya_ev_yasam_dalina_gider() -> None:
    """Trendyol bunlari Elektronik altinda tutar; ManiCepte V5 `ev-yasam/ev-aletleri` altinda."""
    rows = sid.load_equivalences()
    for row in rows.values():
        if row.path.startswith(
            ("Elektronik > Elektrikli Ev Aletleri", "Elektronik > Beyaz Eşya & İklimlendirme")
        ):
            assert row.target is not None and row.target.startswith("ev-yasam/"), row.path
            assert row.target is not None and not row.target.startswith("elektronik/"), row.path


def test_hedef_kitle_gozleme_dayanir() -> None:
    # Gozlenen degerler (12 Aralik 2026, 7 sayfa): gender Kadin/Erkek/Unisex, cinsiyetsizde BOS,
    # kiz/erkek cocukta gender Kadin/Erkek ama webGender "Cocuk"; unisex urunde webGender Kadin.
    assert sid.audience("Kadın", None) == sid.FEMALE
    assert sid.audience("Erkek", "Erkek") == sid.MALE
    assert (
        sid.audience("Unisex", "Kadın") == sid.UNISEX
    )  # webGender (vitrin) cocuk disinda yok sayilir
    assert sid.audience("Kadın", "Çocuk") == sid.CHILD
    assert sid.audience("Erkek", "Çocuk") == sid.CHILD
    assert (
        sid.audience("", None) == sid.UNKNOWN
    )  # {id: 1, name: ""}: kimlik tek basina anlam tasimaz
    assert sid.audience(None, None) == sid.UNKNOWN
    assert sid.audience("Bilinmeyen Yeni Deger", "Baska") == sid.UNKNOWN


def test_iliski_siniflari_ayirt_edilir() -> None:
    index = sid.SourceIdIndex({}, {}, {})
    res = sid.Resolution(sid.EQUIVALENT, "ev-yasam/mobilya", 1, 1, 90, "same", "onayli")
    assert index.relate("ev-yasam/mobilya", res) == "same"
    assert index.relate("ev-yasam", res) == "v5_broader"  # mevcut daha genel: inceltme adayi
    assert index.relate("ev-yasam/mobilya/koltuk", res) == "v5_narrower"  # KAYBEDILMEZ
    assert index.relate("moda/canta", res) == "conflict"
    assert index.relate(None, res) == "none"
    assert index.relate("moda/canta", sid.Resolution(sid.NO_SOURCE_ID)) == "none"
    # Belirsiz esdeger ya da onaysiz oneri: ayri dallar celiski degil belirsiz sayilir.
    amb = replace(res, relation="ambiguous")
    assert index.relate("moda/canta", amb) == "ambiguous"
    proposed = replace(res, reason=sid.PROPOSED, state="oneri")
    assert index.relate("moda/canta", proposed) == "ambiguous"


# ----------------------------- 2. gercek ag uzerinde cozum -----------------------------


@pytest.fixture
def index(world) -> sid.SourceIdIndex:  # noqa: F811
    with _owner() as conn:
        return sid.SourceIdIndex.load(conn, [])


@pytest.mark.integration
def test_giyimde_cinsiyet_duyarli_cozum_ve_belirsizde_karar_yok(index: sid.SourceIdIndex) -> None:
    jeans = 1186  # Giyim > Alt Giyim > Jeans
    cases = {
        ("Erkek", None): "moda/erkek-giyim/alt-giyim",
        ("Kadın", None): "moda/kadin-giyim/alt-giyim",
        ("Kadın", "Çocuk"): "anne-bebek/cocuk-giyim",
        ("Erkek", "Çocuk"): "anne-bebek/cocuk-giyim",
    }
    for (gender, web), path in cases.items():
        res = index.resolve(jeans, gender=gender, web_gender=web, include_proposed=True)
        assert (res.reason, res.path) == (sid.EQUIVALENT, path)
        assert res.relation == "ambiguous" and res.state == "oneri"
    for gender in ("Unisex", "", None):
        res = index.resolve(jeans, gender=gender, include_proposed=True)
        assert (res.reason, res.path) == (sid.UNDECIDED, None)  # uydurma yok, ustten de sizmaz
    # Onaysiz oneri: yol onerilir ama YAZILABILIR DEGIL.
    proposed = index.resolve(jeans, gender="Erkek")
    assert proposed.reason == sid.PROPOSED and not proposed.writable


@pytest.mark.integration
def test_inceleme_satiri_ust_dugume_sizmaz(index: sid.SourceIdIndex) -> None:
    child = next(n["id"] for n in _tree() if n["isLeaf"] and 2997 in n["pathIds"])
    res = index.resolve(child, include_proposed=True)
    # Ustte yalniz kok eslesmesi var; ama "Dijital Kod" icin karar verilmedi: sessizce kok sayilmaz.
    assert res.reason == sid.UNDECIDED and res.path is None


@pytest.mark.integration
def test_otuz_urunluk_ornekte_kanit_v5_ile_celismez(index: sid.SourceIdIndex) -> None:
    rows = [
        r
        for r in csv.reader(FIXTURE.open(encoding="utf-8"), delimiter="\t")
        if r and not r[0].startswith("#") and r[0] != "ext_id"
    ]
    assert len(rows) == 30
    onaysiz: Counter[tuple[str, str]] = Counter()
    onayli: Counter[tuple[str, str]] = Counter()
    for _ext, cid, v5, gender, web in rows:
        kwargs = {"gender": gender or None, "web_gender": web or None}
        r0 = index.resolve(int(cid), **kwargs)
        onaysiz[(r0.reason, index.relate(v5, r0))] += 1
        r1 = index.resolve(int(cid), include_proposed=True, **kwargs)
        onayli[(r1.reason, index.relate(v5, r1))] += 1
        assert r0.reason != sid.EQUIVALENT  # onaysiz oneri ASLA yazilabilir olmaz
    # Onaylanirsa: 29'u V5 ile ayni, 1'i (unisex tisort) karar yok; celiski ve inceltme YOK.
    assert onayli == {(sid.EQUIVALENT, "same"): 29, (sid.UNDECIDED, "none"): 1}
    # Bugunku durum: yalniz exact_name atasi (Telefon) yazilabilir ve V5'ten daha genel kalir.
    assert onaysiz == {
        (sid.PROPOSED, "same"): 25,
        (sid.ANCESTOR, "v5_narrower"): 4,
        (sid.UNDECIDED, "none"): 1,
    }


@pytest.mark.integration
def test_kapsam_acma_baska_dala_giden_dugumde_reddedilir(world) -> None:  # noqa: F811
    path = (
        "elektronik/elektrikli-ev-aletleri"  # Trendyol'da Elektronik altinda, ManiCepte'de ev-yasam
    )
    with _owner() as conn, pytest.raises(scope_mod.ScopeError, match="baska bir dala"):
        scope_mod.set_scope(
            conn, path, "apply", by="test", reason="yanlis dala acilmamali (karar 0289 testi)"
        )
    # Dal degistirmeyen (kimlik) dugumde kapsam hala acilabilir.
    with _owner() as conn:
        row = scope_mod.set_scope(
            conn, "giyim", "apply", by="test", reason="giyim dali icin guard testi 0289"
        )
        assert row.mode == "apply"
        scope_mod.set_scope(conn, "giyim", "off", by="test", reason="geri al 0289 testi gerekce")


@pytest.mark.integration
def test_onayli_esdeger_yalniz_kategorisiz_urune_yazilir_ve_koken_izlenir(world) -> None:  # noqa: F811
    approved = sid.load_equivalences()
    # Insan karari: Akilli Cep Telefonu -> cep-telefonu (onerilen satir onaylandi).
    approved[3719] = replace(approved[3719], state="onayli")
    empty, ext1 = _product(world, "eq-phone")
    other, ext2 = _product(world, "eq-has-cat", category="elektronik/telefon/cep-telefonu")
    unapproved, ext3 = _product(world, "eq-furniture")
    _snapshot(world, ext1, 5473)
    _snapshot(world, ext2, 5473)
    approved[2422] = replace(approved[2422], state="oneri")  # onaysiz satir simulasyonu
    _snapshot(world, ext3, 2422)  # Koltuk Takimi: onaysiz oneri
    counts = _apply(equivalences=approved)
    assert counts.category_set == 1
    path, detail, version = _category_of(empty)
    assert (
        path == "elektronik/telefon/cep-telefonu"
    )  # exact_name atasi Telefon'dan DAHA OZEL esdeger
    assert detail == f"source_id_5473_m{sid.MAP_VERSION}_equivalent"
    assert version == sid.SOURCE_ID_RULE_VERSION
    assert _category_of(other)[0] == "elektronik/telefon/cep-telefonu"  # mevcut deger ezilmez
    assert _category_of(unapproved)[0] is None  # onaysiz oneri yazilmaz
    assert counts.reasons[sid.PROPOSED] == 1
    # Geri alma bu isin yazdigini siler; kaynak kimligi snapshot'ta kalir.
    with _owner() as conn:
        assert (
            pa.undo_parents(
                conn, by_source_id=True, allow_concurrent_catalog_build=True
            ).category_set
            == 1
        )
    assert _category_of(empty)[0] is None


@pytest.mark.integration
def test_rapor_onay_listesini_ve_simulasyonu_gosterir(world) -> None:  # noqa: F811
    pid, ext = _product(world, "eq-report", category="moda")  # V5 'moda' kokune dusmus (zayif)
    _snapshot(world, ext, 1182)  # Giyim > Elbise (kadin elbisesi)
    with psycopg.connect(database_url("DATABASE_URL_OWNER")) as conn:
        today = pa.report_source_id(conn, merchant_slug="trendyol")
        assumed = pa.report_source_id(conn, merchant_slug="trendyol", assume_proposed=True)
    # Onayli satir: V5 (`moda`) daha genel kalir -> inceltme adayi.
    assert any(
        r.state == "categorized" and r.reason == "v5_broader" and r.eq_state == "onayli"
        for r in today
    )
    assert any(
        r.state == "categorized" and r.reason == "v5_broader" and r.via == 1182 for r in assumed
    )
    assert _category_of(pid)[0] == "moda"  # rapor HICBIR sey yazmaz
