"""Dogrulanmis kaynak kategori kimligi ile kategori yazimi (karar 0288): gercek PostgreSQL.

Gercek 3.867 dugumluk Trendyol agaci ve `external_category_map` uzerinde (migration 0097/0102).
Dogrulananlar: kapsam kapaliyken yalniz mevcut 158 dugumden en derin ata (yaprak olusturulmus
dugum, kapali); kapsam etkinken yaprak; mevcut kategori EZILMEZ; liste karti (kimliksiz) ve
agacta olmayan kimlik yazilmaz; en yeni snapshot kullanilir; tekrar kosu yazmaz; geri alma yalniz
bu isin yazdigini ve urunde hala ayni deger varsa geri alir; kaynak kimligi urune KOPYALANMAZ.
"""

from __future__ import annotations

from collections.abc import Iterator

import psycopg
import pytest

from classify import parent_apply as pa
from classify import source_id as sid
from classify.run import ClassifyAborted
from db.connection import database_url

pytestmark = pytest.mark.integration

PHONE_LEAF_EXT = 5473  # IOS Cep Telefonlari (yaprak, olusturulmus dugum)
PHONE_ANCESTOR = "elektronik/telefon"  # mevcut 158 dugumden biri (exact_name)
JEAN_LEAF_EXT = 1186  # Giyim > Alt Giyim > Jeans (tamami olusturulmus)
LAPTOP_LEAF_EXT = 1583  # Elektronik > Bilgisayar Grubu > ... > Dizustu Bilgisayar
TAG = "sid-test"


def _owner() -> psycopg.Connection:
    return psycopg.connect(database_url("DATABASE_URL_OWNER"))


@pytest.fixture
def world() -> Iterator[dict[str, object]]:
    try:
        conn = _owner()
    except psycopg.OperationalError as error:  # pragma: no cover
        pytest.skip(f"yerel veritabani yok: {error}")
    created_merchant = False
    with conn, conn.cursor() as cur:
        cur.execute("SELECT id FROM merchant WHERE slug = 'trendyol'")
        found = cur.fetchone()
        if found is None:
            cur.execute(
                """INSERT INTO merchant (slug, name, domain, source_type, trust_score)
                   VALUES ('trendyol', 'Trendyol', 'trendyol.com', 'xml_feed', 80) RETURNING id"""
            )
            found = cur.fetchone()
            created_merchant = True
        merchant_id = int(found[0])  # type: ignore[index]
        cur.execute("SELECT count(*) FROM external_category WHERE source = 'trendyol'")
        if int(cur.fetchone()[0]) != 3867:  # type: ignore[index]
            pytest.skip("Trendyol kategori agaci (migration 0097/0102) yuklu degil")
        # Onceki yarim kalmis kosudan artik varsa temizle.
        cur.execute(
            "DELETE FROM collection_run WHERE started_by IN "
            "(SELECT id FROM app_user WHERE email = %s)",
            (f"{TAG}@test.local",),
        )
        cur.execute("DELETE FROM app_user WHERE email = %s", (f"{TAG}@test.local",))
        cur.execute(
            "INSERT INTO app_user (email, role) VALUES (%s, 'admin') RETURNING id",
            (f"{TAG}@test.local",),
        )
        cur.execute("SELECT enabled FROM collection_source WHERE source = 'trendyol'")
        was_enabled = bool(cur.fetchone()[0])  # type: ignore[index]
        cur.execute("UPDATE collection_source SET enabled = TRUE WHERE source = 'trendyol'")
        cur.execute(
            """INSERT INTO collection_run
                   (source, started_by, status, max_requests, reserved_at, expires_at)
               VALUES ('trendyol', (SELECT id FROM app_user WHERE email = %s), 'completed', 10,
                       now(),
                       now() + interval '1 day') RETURNING id""",
            (f"{TAG}@test.local",),
        )
        run_id = int(cur.fetchone()[0])  # type: ignore[index]
    ctx: dict[str, object] = {"merchant_id": merchant_id, "run_id": run_id}
    yield ctx
    with _owner() as c, c.cursor() as cur:
        cur.execute("DELETE FROM classifier_scope")
        cur.execute(
            "DELETE FROM product_classification WHERE product_id IN "
            "(SELECT id FROM product WHERE source_external_id LIKE %s)",
            (f"{TAG}-%",),
        )
        cur.execute("DELETE FROM product_classification_state WHERE scope = 'merchant:trendyol'")
        cur.execute("UPDATE offer SET product_id = NULL WHERE external_id LIKE %s", (f"{TAG}-%",))
        cur.execute("DELETE FROM product WHERE source_external_id LIKE %s", (f"{TAG}-%",))
        cur.execute("DELETE FROM source_product_snapshot WHERE external_id LIKE %s", (f"{TAG}-%",))
        cur.execute("DELETE FROM offer WHERE external_id LIKE %s", (f"{TAG}-%",))
        cur.execute(
            "DELETE FROM collection_run WHERE started_by IN "
            "(SELECT id FROM app_user WHERE email = %s)",
            (f"{TAG}@test.local",),
        )
        cur.execute(
            "UPDATE collection_source SET enabled = %s WHERE source = 'trendyol'", (was_enabled,)
        )
        cur.execute("DELETE FROM app_user WHERE email = %s", (f"{TAG}@test.local",))
        if created_merchant:
            cur.execute("DELETE FROM merchant WHERE id = %s", (merchant_id,))


def _product(world: dict[str, object], key: str, *, category: str | None = None) -> tuple[int, str]:
    """Urun + kaynak teklif; `category` (yol) verilirse urunde ZATEN bir kategori vardir."""
    ext = f"{TAG}-{key}"
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            """INSERT INTO offer (merchant_id, external_id, url, title_raw, current_price, in_stock)
               VALUES (%s, %s, %s, %s, 10000, TRUE) RETURNING id""",
            (world["merchant_id"], ext, f"https://www.trendyol.com/x/{ext}-p-1", f"urun {key}"),
        )
        offer_id = int(cur.fetchone()[0])  # type: ignore[index]
        cur.execute(
            """INSERT INTO product (slug, title, primary_image_url, source_merchant_id,
                                    source_external_id, source_offer_id, publication_state,
                                    min_price,
                                    category_id)
               VALUES (%s, %s, 'https://img.example/x.jpg', %s, %s, %s, 'draft', 5000,
                       (SELECT id FROM category WHERE path = %s))
               RETURNING id""",
            (f"{TAG}-{key}", f"urun {key}", world["merchant_id"], ext, offer_id, category),
        )
        return int(cur.fetchone()[0]), ext  # type: ignore[index]


def _second_run(world: dict[str, object]) -> int:
    with _owner() as conn, conn.cursor() as cur:
        # Kota/aralik tetikleyicisi bu testin konusu degil (yalniz ikinci bir kosu satiri gerekir).
        cur.execute("SET LOCAL session_replication_role = 'replica'")
        cur.execute(
            """INSERT INTO collection_run (source, started_by, status, max_requests, reserved_at,
                                           expires_at, closed_at)
               SELECT 'trendyol', started_by, 'completed', 10, now(),
                      now() + interval '1 day', now()
                 FROM collection_run WHERE id = %s RETURNING id""",
            (world["run_id"],),
        )
        return int(cur.fetchone()[0])  # type: ignore[index]


def _snapshot(
    world: dict[str, object],
    ext: str,
    category_ext: int,
    *,
    at: str = "now()",
    run_id: int | None = None,
) -> None:
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            f"""INSERT INTO source_product_snapshot
                    (run_id, source, external_id, observed_at, extractor_version, rule_version,
                     content_hash, category_external_id)
                VALUES (%s, 'trendyol', %s, {at}, 1, 1, repeat('a', 64), %s)""",
            (run_id or world["run_id"], ext, category_ext),
        )


def _category_of(product_id: int) -> tuple[str | None, str | None, int | None]:
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            """SELECT c.path, pc.detail, pc.rule_version FROM product p
                 LEFT JOIN category c ON c.id = p.category_id
                 LEFT JOIN product_classification pc ON pc.product_id = p.id
                WHERE p.id = %s""",
            (product_id,),
        )
        return cur.fetchone()  # type: ignore[return-value]


def _apply(**kwargs: object) -> pa.ParentCounts:
    with _owner() as conn:
        return pa.apply_parents(
            conn,
            merchant_slug="trendyol",
            by_source_id=True,
            allow_concurrent_catalog_build=True,
            **kwargs,  # type: ignore[arg-type]
        )


def _open_scope(path: str) -> None:
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            """INSERT INTO classifier_scope (scope_category_id, mode, decided_by, note)
               VALUES ((SELECT id FROM category WHERE path = %s), 'apply', 'test', 'sid test') """,
            (path,),
        )


def test_kapsam_kapaliyken_yalniz_mevcut_dugumlerden_en_derin_ata(world) -> None:
    pid, ext = _product(world, "phone")
    _snapshot(world, ext, PHONE_LEAF_EXT)
    counts = _apply()
    assert counts.category_set == 1
    path, detail, version = _category_of(pid)
    assert path == PHONE_ANCESTOR  # olusturulmus yaprak KAPALI: en derin kullanilabilir ata
    assert version == sid.SOURCE_ID_RULE_VERSION
    assert detail == f"source_id_{PHONE_LEAF_EXT}_m{sid.MAP_VERSION}_ancestor"


def test_kapsam_etkinken_yaprak_yazilir_ve_kaynak_kimligi_urune_kopyalanmaz(world) -> None:
    with _owner() as conn:
        index = sid.SourceIdIndex.load(conn, ["giyim"])
    leaf_path = index.resolve(JEAN_LEAF_EXT).path
    assert leaf_path is not None and leaf_path.startswith("giyim/")
    _open_scope("giyim")
    pid, ext = _product(world, "jean")
    _snapshot(world, ext, JEAN_LEAF_EXT)
    assert _apply().category_set == 1
    path, detail, _ = _category_of(pid)
    assert path == leaf_path
    assert detail is not None and detail.endswith("_leaf")
    # Kaynak ve ManiCepte kategorisi ayri: urun tablosunda kaynak kimligi kolonu yoktur.
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT column_name FROM information_schema.columns WHERE table_name = 'product'"
        )
        assert not [c for (c,) in cur.fetchall() if "external_category" in c]


def test_kapali_dalda_kimlik_yazilmaz_ve_neden_sayilir(world) -> None:
    pid, ext = _product(world, "jean-closed")
    _snapshot(world, ext, JEAN_LEAF_EXT)
    counts = _apply()
    assert counts.category_set == 0
    # Cinsiyeti bilinmeyen giyim: esdeger tablosu karar vermez (undecided), kapali dala da yazilmaz.
    assert counts.reasons[sid.UNDECIDED] + counts.reasons[sid.CLOSED] == 1
    assert _category_of(pid)[0] is None


def test_mevcut_kategori_ezilmez_ve_raporda_uyum_gorulur(world) -> None:
    pid, ext = _product(world, "has-cat", category="elektronik/telefon/cep-telefonu")
    _snapshot(world, ext, PHONE_LEAF_EXT)
    counts = _apply()
    assert counts.category_set == 0
    assert _category_of(pid)[0] == "elektronik/telefon/cep-telefonu"
    with _owner() as conn:
        rows = pa.report_source_id(conn, merchant_slug="trendyol")
    agree = {r.reason: r.products for r in rows if r.state == "categorized"}
    # Mevcut daha ozel (cep-telefonu), kanit atada (elektronik/telefon): ayni dal.
    assert agree.get("v5_narrower") == 1


def test_kimliksiz_liste_karti_ve_agacta_olmayan_kimlik_yazilmaz(world) -> None:
    list_pid, _ = _product(world, "list-card")  # snapshot yok
    bad_pid, bad_ext = _product(world, "bad-id")
    _snapshot(world, bad_ext, 999_999_999)
    counts = _apply()
    assert counts.category_set == 0
    assert counts.reasons[sid.NO_SOURCE_ID] >= 1
    assert counts.reasons[sid.UNMAPPED] >= 1
    assert _category_of(list_pid)[0] is None and _category_of(bad_pid)[0] is None


def test_en_yeni_snapshot_kullanilir(world) -> None:
    pid, ext = _product(world, "moved")
    _snapshot(world, ext, JEAN_LEAF_EXT, at="now() - interval '2 days'")
    _snapshot(world, ext, PHONE_LEAF_EXT, at="now()", run_id=_second_run(world))
    assert _apply().category_set == 1
    assert _category_of(pid)[0] == PHONE_ANCESTOR


def test_tekrar_kosu_yazmaz_ve_geri_alma_yalniz_kendi_yazdigini_alir(world) -> None:
    mine, ext1 = _product(world, "undo-mine")
    other, ext2 = _product(world, "undo-other")
    _snapshot(world, ext1, PHONE_LEAF_EXT)
    _snapshot(world, ext2, PHONE_LEAF_EXT)
    assert _apply().category_set == 2
    assert _apply(rescan=True).category_set == 0  # kategorisiz urun kalmadi
    # Baska bir yazar sonradan degistirdi: geri alma buna dokunmaz.
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            "UPDATE product SET category_id = "
            "(SELECT id FROM category WHERE path = 'elektronik/telefon/cep-telefonu')"
            " WHERE id = %s",
            (other,),
        )
    with _owner() as conn:
        undone = pa.undo_parents(conn, by_source_id=True, allow_concurrent_catalog_build=True)
    assert undone.category_set == 1
    assert _category_of(mine)[0] is None
    assert _category_of(other)[0] == "elektronik/telefon/cep-telefonu"


def test_yalniz_trendyol_magazasi_kimlik_kaniti_kullanabilir(world) -> None:
    with _owner() as conn, pytest.raises(ClassifyAborted):
        pa.apply_parents(conn, merchant_slug="aliexpress", by_source_id=True)


def test_ebeveyn_modu_varsayilan_davranisi_degismedi() -> None:
    assert pa.PARENT_RULE_VERSION == 50
    assert sid.SOURCE_ID_RULE_VERSION == 51


# --- Kayitli veriyle (DB yok): esleme tutarliligi ve kullanilabilirlik (karar 0288) ---

_ROOT = __import__("pathlib").Path(__file__).resolve().parents[3]


def _mapping_rows() -> list[dict[str, str]]:
    import csv

    with (_ROOT / "docs/reference/trendyol/category-tree-map.csv").open(encoding="utf-8") as f:
        return list(csv.DictReader(f))


def test_kayitli_esleme_yapisal_olarak_tutarli() -> None:
    """Dugumun ManiCepte yolu ebeveyninin altindadir; olusturulan dugumun adi kaynakla ayni."""
    rows = _mapping_rows()
    by_id = {r["trendyol_id"]: r for r in rows}
    assert len(rows) == 3867
    assert sum(r["action"] == "match" for r in rows) == 5
    for r in rows:
        parent = by_id.get(r["trendyol_parent_id"]) if r["trendyol_parent_id"] else None
        if r["trendyol_parent_id"]:
            assert parent is not None
            assert r["manicepte_path"].startswith(parent["manicepte_path"] + "/")
        if r["action"] == "create":
            assert r["manicepte_name"] == r["trendyol_path"].split(">")[-1].strip()


def test_kapsam_kapaliyken_kullanilabilirlik_olculmus_degerlerdedir() -> None:
    """Kapsam yokken yalniz 5 eslenen dugum kullanilabilir.

    3.361 yapraktan yalniz 18'i (derinlik >= 2 atasi olan) kimlikle yazilabilir; 1.235'i yalniz
    kok, 2.108'i kapali dalda. Kapsam acilmadan kimlik kaniti bilincli olarak dar kalir (0153 §5).
    """
    import json

    rows = _mapping_rows()
    by_id = {r["trendyol_id"]: r for r in rows}
    tree = json.loads(
        (_ROOT / "docs/reference/trendyol/product-categories.parsed.json").read_text("utf-8")
    )
    nodes = tree if isinstance(tree, list) else tree["categories"]
    leaves = [str(n["id"]) for n in nodes if n["isLeaf"]]
    outcome = {"ancestor": 0, "root_only": 0, "closed": 0}
    for leaf in leaves:
        cur = by_id[leaf]
        found = None
        while cur is not None:
            if cur["action"] == "match":
                found = cur
                break
            cur = by_id.get(cur["trendyol_parent_id"]) if cur["trendyol_parent_id"] else None
        if found is None:
            outcome["closed"] += 1
        elif found["manicepte_path"].count("/") + 1 < sid.MIN_ANCESTOR_DEPTH:
            outcome["root_only"] += 1
        else:
            outcome["ancestor"] += 1
    assert len(leaves) == 3361
    assert outcome == {"ancestor": 18, "root_only": 1235, "closed": 2108}
