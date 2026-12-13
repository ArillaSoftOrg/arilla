"""Marka kimligi: kaynak markasi <-> kanonik marka (karar 0296).

Bolum 1: DB'siz saf cozumleyici. Bolum 2: gercek PostgreSQL (0146), Trendyol'un kayitli 31
referans urunundeki `brand.id` / `webBrand.id` ve ham marka adlariyla (fixtures/trendyol_brands31).
"""

from __future__ import annotations

import csv
from pathlib import Path

import psycopg
import pytest
from test_classify_source_id import (  # noqa: F401  (fixture ve yardimcilar)
    _owner,
    _product,
    _second_run,
    _snapshot,
    world,
)

from classify import brand_identity as bi
from classify.brand_link import BrandIndex, NotLocalError

FIXTURE = Path(__file__).parent / "fixtures" / "trendyol_brands31.tsv"

BRANDS = [
    (1, "Hiking", "hiking"),
    (2, "Xiaomi", "xiaomi"),
    (3, "Loreal Paris", "lorealparis"),
    (4, "Apple", "apple"),
    (5, "Mavi", "mavi"),
    (6, "Mavi", "mavi"),  # ayni anahtara iki kanonik satir: belirsiz
    (7, "Levi's", "levi's"),
    (8, "Anker", "anker"),
]
INDEX = BrandIndex(BRANDS)


def _obs(sid: int, raw: str | None, **kw: object) -> bi.Observation:
    return bi.Observation(sid, kw.pop("web", None), raw, **kw)  # type: ignore[arg-type]


def _one(*obs: bi.Observation, aliases: bi.AliasIndex | None = None) -> bi.Decision:
    return bi.resolve_source_brand(list(obs), INDEX, aliases, merchant_name="Trendyol")


# --- Ad ve yazim normalizasyonu ---------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "brand_id"),
    [
        ("HİKİNG", 1),  # Turkce buyuk I/İ
        ("hiking", 1),
        ("Hi-king", 1),  # noktalama
        ("  XIAOMI  ", 2),
        ("L’Oréal Paris", 3),  # tipografik kesme + aksan
        ("L'OREAL  PARIS", 3),
        ("Levi's", 7),
    ],
)
def test_yazim_farklari_ayni_markaya_gider(raw: str, brand_id: int) -> None:
    d = _one(_obs(10, raw))
    assert (d.status, d.brand_id, d.basis) == (bi.LINKED, brand_id, bi.BASIS_NAME_KEY)


@pytest.mark.parametrize(
    ("raw", "status"),
    [
        (None, bi.JUNK),
        ("", bi.JUNK),
        ("No Brand", bi.JUNK),
        ("Markasız", bi.JUNK),
        ("Trendyol", bi.JUNK),  # magaza adi
        ("Hype Store", bi.SELLER),
        ("Yepyeni Marka", bi.UNLINKED),  # temiz ama kanonik karsiligi yok: MARKA ACILMAZ
    ],
)
def test_markasiz_bilinmeyen_ve_satici(raw: str | None, status: str) -> None:
    d = _one(_obs(11, raw))
    assert d.status == status and d.brand_id is None


def test_belirsiz_anahtar_birlestirilmez_ve_takma_ad_cozer() -> None:
    d = _one(_obs(12, "Mavi"))
    assert d.status == bi.AMBIGUOUS and d.brand_id is None
    resolved = _one(_obs(12, "Mavi"), aliases=bi.AliasIndex([bi.Alias(5, "mavi", None)]))
    assert (resolved.status, resolved.brand_id, resolved.basis) == (bi.LINKED, 5, bi.BASIS_ALIAS)
    # Magazaya ozel takma ad genel olana ustundur; baska magazayi etkilemez.
    scoped = bi.AliasIndex([bi.Alias(5, "mavi", "trendyol"), bi.Alias(6, "mavi", None)])
    assert scoped.lookup("trendyol", "mavi") == 5 and scoped.lookup("hepsiburada", "mavi") == 6


def test_takma_ad_yazim_farkini_ayni_markaya_baglar() -> None:
    aliases = bi.AliasIndex([bi.Alias(3, "loreal", "trendyol")])
    d = _one(_obs(13, "L'Oréal"), aliases=aliases)
    assert (d.status, d.brand_id, d.basis) == (bi.LINKED, 3, bi.BASIS_ALIAS)


# --- Celiski, baslik ve uyumluluk -----------------------------------------------------------------


def test_ayni_kimlik_ayni_marka_birden_cok_urun_celiski_degildir() -> None:
    d = _one(_obs(14, "Apple", web=101), _obs(14, "APPLE", web=101), _obs(14, "apple"))
    assert d.status == bi.LINKED and d.brand_id == 4 and d.web_brand_id == 101


def test_ayni_kimlik_farkli_ad_ya_da_vitrin_kimligi_celiskidir() -> None:
    names = _one(_obs(15, "Apple"), _obs(15, "Xiaomi"))
    assert names.status == bi.CONFLICT and names.brand_id is None
    web = _one(_obs(16, "Apple", web=1), _obs(16, "Apple", web=2))
    assert web.status == bi.CONFLICT and web.evidence["web_brand_ids"] == [1, 2]
    # Bos gozlem celiski yaratmaz.
    assert _one(_obs(17, "Apple"), _obs(17, None)).status == bi.LINKED


def test_baslik_tek_basina_marka_degildir() -> None:
    # Kaynak markasi cop: basliktaki Xiaomi ASLA baglanti olmaz.
    d = _one(_obs(18, "No Brand", title="Xiaomi Tost Makinesi 1800 W"))
    assert d.status == bi.JUNK and d.brand_id is None
    assert d.evidence["title_brand"] == "Xiaomi" and d.evidence["title_only_not_linked"]
    # Kaynak markasi eslesmiyor: yine baglanti yok.
    other = _one(_obs(19, "Yepyeni Marka", title="Xiaomi Tost Makinesi"))
    assert other.status == bi.UNLINKED and other.brand_id is None


def test_baslik_kaynakla_celisiyorsa_kaynak_kalir_ve_bayrak_dusulur() -> None:
    d = _one(_obs(20, "Hiking", title="Xiaomi Tost Makinesi 1800 W"))
    assert d.status == bi.LINKED and d.brand_id == 1
    assert d.evidence["title_brand"] == "Xiaomi" and d.evidence["title_disagrees"]


def test_uyumluluk_markasi_urun_markasi_degildir() -> None:
    d = _one(_obs(21, "Anker", title="Spigen iPhone 15 için Kılıf", accessory=True))
    assert d.status == bi.LINKED and d.brand_id == 8
    assert "Apple" in d.evidence["compatibility_brands"]
    assert "title_brand" not in d.evidence  # basliktaki Apple urun markasi sayilmadi


def test_urun_markasiyla_fark_bayragi() -> None:
    same = _one(_obs(22, "Hiking", product_brand_id=1))
    assert not same.evidence.get("product_brand_differs")
    diff = _one(_obs(22, "Hiking", product_brand_id=2))
    assert diff.evidence["product_brand_differs"] and diff.brand_id == 1  # kaynak oncelikli


def test_rapor_sayilari() -> None:
    ds = bi.resolve_all(
        [
            _obs(1, "Apple", product_brand_id=4),
            _obs(2, "Hiking"),
            _obs(3, "No Brand"),
            _obs(4, "Mavi"),
            _obs(5, "Yeni"),
        ],
        INDEX,
    )
    r = bi.build_report(ds)
    assert dict(r.statuses) == {
        bi.LINKED: 2,
        bi.JUNK: 1,
        bi.AMBIGUOUS: 1,
        bi.UNLINKED: 1,
    }
    assert r.vs_product["agrees_with_product_brand"] == 1
    assert r.vs_product["product_brand_missing"] == 1


# --- Gercek 31 referans urun (kayitli) -------------------------------------------------------


def _fixture() -> list[tuple[int, int | None, str, str, int | None]]:
    out = []
    for r in csv.reader(FIXTURE.open(encoding="utf-8"), delimiter="\t"):
        if not r or r[0].startswith("#"):
            continue
        sid, web, raw, canonical, _ext = r
        out.append((int(sid), int(web) if web else None, raw, canonical, None))
    return out


def test_gercek_31_urun_kaynak_markasi_kanonige_baglanir() -> None:
    rows = _fixture()
    assert len(rows) == 31
    canon_names = sorted({c for *_x, c, _ in rows})
    index = BrandIndex([(i + 1, n, n.lower().replace(" ", "")) for i, n in enumerate(canon_names)])
    ds = bi.resolve_all([bi.Observation(s, w, raw) for s, w, raw, _c, _ in rows], index)
    by_id = {d.source_brand_id: d for d in ds}
    assert len(ds) == 27  # 31 urun, 27 farkli marka kimligi (Apple/Lenovo/MSI/Sinbo iki urun)
    assert {d.status for d in ds} == {bi.LINKED}
    # Her kimlik, fikstürdeki kanonik adin markasina gider ("HİKİNG" -> Hiking, "D'VERS" -> D'Vers).
    for s, _w, _raw, canonical, _ in rows:
        assert index.unique[bi.brand_key(canonical)] == by_id[s].brand_id
    assert by_id[1617].web_brand_id == 101470  # Apple: iki urun, ayni kimlik, ayni vitrin
    assert by_id[1942164].web_brand_id is None  # vitrin kimligi olmayan marka


# --- DB: yazma, idempotans, insan satiri, geri alma, yerel kilidi (0146) -------------------

BTAG = "bi-test"


@pytest.fixture
def brands(world):  # noqa: F811
    with _owner() as conn, conn.cursor() as cur:
        cur.execute("DELETE FROM brand WHERE slug LIKE %s", (f"{BTAG}-%",))
        ids = {}
        for key, name in {
            "hiking": "Bitest Hiking",
            "apple": "Bitest Apple",
            "dup1": "Bitest Dup",
            "dup2": "Bitest Dup",
        }.items():
            cur.execute(
                "INSERT INTO brand (slug, name, name_norm) VALUES (%s, %s, %s) RETURNING id",
                (f"{BTAG}-{key}", name, name.lower().replace(" ", "")),
            )
            ids[key] = int(cur.fetchone()[0])  # type: ignore[index]
    yield ids
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            "DELETE FROM source_brand WHERE source = 'trendyol' AND source_brand_id >= 900000"
        )
        cur.execute("DELETE FROM brand_alias WHERE alias_key LIKE 'bitest%'")
        cur.execute("UPDATE product SET brand_id = NULL WHERE source_external_id LIKE 'sid-test-%'")
        cur.execute("DELETE FROM brand WHERE slug LIKE %s", (f"{BTAG}-%",))


def _brand_snapshot(world, ext: str, brand_id: int, web: int | None, raw: str) -> None:  # noqa: F811
    with _owner() as conn, conn.cursor() as cur:
        cur.execute("UPDATE offer SET brand_raw = %s WHERE external_id = %s", (raw, ext))
        cur.execute(
            """INSERT INTO source_product_snapshot
                   (run_id, source, external_id, observed_at, extractor_version, rule_version,
                    content_hash, brand_external_id, web_brand_external_id, category_name_path)
               VALUES (%s, 'trendyol', %s, now(), 1, 1, repeat('c', 64), %s, %s, %s)""",
            (world["run_id"], ext, brand_id, web, ["Giyim", "Elbise"]),
        )


def _run_identity(*, apply: bool = False) -> tuple[list[bi.Decision], int]:
    with _owner() as conn:
        snap, merchant_name = bi.read_observations(conn, limit=100000)
        mine = [o for o in snap.observations if o.source_brand_id >= 900000]
        decisions = bi.resolve_all(
            mine,
            BrandIndex.load(conn),
            bi.AliasIndex.load(conn),
            merchant_name=merchant_name,
        )
        written = bi.apply_decisions(conn, snap, decisions) if apply else 0
    return decisions, written


@pytest.mark.integration
def test_kaynak_markasi_yazilir_idempotent_ve_urun_markasi_degismez(world, brands) -> None:  # noqa: F811
    p1, ext1 = _product(world, "bi-a")
    p2, ext2 = _product(world, "bi-b")
    p3, ext3 = _product(world, "bi-c")
    p4, ext4 = _product(world, "bi-d")
    _brand_snapshot(world, ext1, 900001, 7001, "BITEST HİKİNG")
    _brand_snapshot(world, ext2, 900002, None, "Bitest Dup")  # belirsiz
    _brand_snapshot(world, ext3, 900003, None, "No Brand")
    _brand_snapshot(world, ext4, 900004, None, "Hic Duyulmamis Marka")
    with _owner() as conn, conn.cursor() as cur:
        cur.execute("SELECT id, brand_id FROM product WHERE id = ANY(%s)", ([p1, p2, p3, p4],))
        before = dict(cur.fetchall())
        cur.execute("SELECT count(*) FROM brand")
        brand_count = cur.fetchone()[0]  # type: ignore[index]
    decisions, written = _run_identity(apply=True)
    by = {d.source_brand_id: d for d in decisions}
    assert by[900001].status == bi.LINKED and by[900001].brand_id == brands["hiking"]
    assert by[900001].web_brand_id == 7001
    assert by[900002].status == bi.AMBIGUOUS and by[900002].brand_id is None
    assert by[900003].status == bi.JUNK and by[900004].status == bi.UNLINKED
    assert written == 4
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT source_brand_id, status, brand_id, basis, resolver_version "
            "FROM source_brand WHERE source_brand_id >= 900000 ORDER BY 1"
        )
        rows = cur.fetchall()
        # Ne yeni marka ne de urun markasi degisti.
        cur.execute("SELECT count(*) FROM brand")
        assert cur.fetchone()[0] == brand_count  # type: ignore[index]
        cur.execute("SELECT id, brand_id FROM product WHERE id = ANY(%s)", ([p1, p2, p3, p4],))
        assert dict(cur.fetchall()) == before
    assert rows[0] == (900001, "linked", brands["hiking"], "name_key", bi.RESOLVER_VERSION)
    assert [r[1] for r in rows] == ["linked", "ambiguous", "junk", "unlinked"]
    assert all(r[2] is None for r in rows[1:])  # linked disinda marka baglanmaz
    # Tekrar kosu: degisiklik yok.
    _again, rewritten = _run_identity(apply=True)
    assert rewritten == 0


@pytest.mark.integration
def test_insan_satiri_ezilmez_takma_ad_cozer_ve_geri_alma_kapsamlidir(world, brands) -> None:  # noqa: F811
    _p, ext = _product(world, "bi-manual")
    _brand_snapshot(world, ext, 900010, None, "Bitest Dup")
    # Insan karari: belirsiz marka `dup1`e elle baglandi.
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            """INSERT INTO source_brand (source, source_brand_id, name_raw, name_key, brand_id,
                   status, basis, resolver_version, observed_at)
               VALUES ('trendyol', 900010, 'Bitest Dup', 'bitestdup', %s, 'linked', 'manual', 1,
                       now())""",
            (brands["dup1"],),
        )
    _run_identity(apply=True)
    with _owner() as conn, conn.cursor() as cur:
        cur.execute("SELECT brand_id, basis FROM source_brand WHERE source_brand_id = 900010")
        assert cur.fetchone() == (brands["dup1"], "manual")  # otomatik kosu ezmedi
    # Onayli takma ad belirsiz anahtari cozer; onaysiz (proposed) cozmez.
    _p2, ext2 = _product(world, "bi-alias")
    _brand_snapshot(world, ext2, 900011, None, "Bitest Dup")
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            "INSERT INTO brand_alias (brand_id, alias_key, alias_raw, kind, source, status) "
            "VALUES (%s, 'bitestdup', 'Bitest Dup', 'spelling', 'trendyol', 'proposed')",
            (brands["dup2"],),
        )
    d, _ = _run_identity()
    assert {x.source_brand_id: x for x in d}[900011].status == bi.AMBIGUOUS
    with _owner() as conn, conn.cursor() as cur:
        cur.execute("UPDATE brand_alias SET status = 'approved' WHERE alias_key = 'bitestdup'")
    d, _ = _run_identity()
    got = {x.source_brand_id: x for x in d}[900011]
    assert (got.status, got.brand_id, got.basis) == (bi.LINKED, brands["dup2"], bi.BASIS_ALIAS)
    # Geri alma yalniz otomatik satirlari siler; insan satiri ve baska surum kalir.
    _run_identity(apply=True)
    with _owner() as conn:
        removed = bi.undo(conn, resolver_version=bi.RESOLVER_VERSION)
    assert removed >= 1
    with _owner() as conn, conn.cursor() as cur:
        cur.execute("SELECT source_brand_id FROM source_brand WHERE source_brand_id >= 900000")
        assert [r[0] for r in cur.fetchall()] == [900010]


@pytest.mark.integration
def test_yazma_yalniz_yerel_ve_tablo_kisitlari(world, brands) -> None:  # noqa: F811
    class Remote:
        class info:  # noqa: N801
            host = "db.example.com"

    with pytest.raises(NotLocalError):
        bi.apply_decisions(Remote(), bi.Snapshot([], {}), [])  # type: ignore[arg-type]
    with _owner() as conn, pytest.raises(NotLocalError):
        bi.undo(Remote(), resolver_version=1)  # type: ignore[arg-type]
    insert = """INSERT INTO source_brand (source, source_brand_id, name_raw, name_key, brand_id,
                    status, basis, resolver_version, observed_at)
                VALUES ('trendyol', 900020, 'x', 'x', %s, %s, 'none', 1, now())"""
    # 'linked' marka ister; marka varken 'linked' disi durum kabul edilmez.
    with _owner() as conn, conn.cursor() as cur, pytest.raises(psycopg.errors.CheckViolation):
        cur.execute(insert, (None, "linked"))
    with _owner() as conn, conn.cursor() as cur, pytest.raises(psycopg.errors.CheckViolation):
        cur.execute(insert, (brands["apple"], "ambiguous"))


def test_uretim_yazimi_genel_kilit_degil_kucuk_referans_kumesiyle_sinirli() -> None:
    class Remote:
        class info:  # noqa: N801
            host = "db.example.com"

    # Kilit varsayilan: uzak veritabani izinsiz yazilamaz.
    with pytest.raises(NotLocalError):
        bi._guard_write(Remote(), 1, False)  # type: ignore[arg-type]
    # Acik izinle bile yalniz kucuk kume: 50 kimlik uzeri reddedilir.
    bi._guard_write(Remote(), bi.PRODUCTION_MAX_BRANDS, True)  # type: ignore[arg-type]
    with pytest.raises(NotLocalError):
        bi._guard_write(Remote(), bi.PRODUCTION_MAX_BRANDS + 1, True)  # type: ignore[arg-type]
