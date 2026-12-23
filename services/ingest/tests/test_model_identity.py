"""Model ve varyant kimligi (karar 0297): saf cozumleyici + gercek PostgreSQL (0147).

Gercek veri: Trendyol'un kayitli 31 referans urunu (fixtures/trendyol_identity31.jsonl; baslik,
marka,
kategori yolu, productCode, productGroupId, slicing, varyant barkodlari, ham ozellikler).
ONEMLI SINIR: kurallar bu 31 urunle gelistirildi; sayilar regresyon kilididir, bagimsiz dogrulama
degildir.
"""

from __future__ import annotations

from pathlib import Path

import psycopg
import pytest
from test_classify_source_id import _owner, world  # noqa: F401  (fixture)

from classify.brand_link import NotLocalError
from resolve import model_identity as mi
from resolve import model_identity_run as run

FIXTURE = Path(__file__).parent / "fixtures" / "trendyol_identity31.jsonl"
ROWS = list(run.read_fixture(FIXTURE))
BY_EXT = {r.inp.external_id: mi.build_identity(r.inp) for r in ROWS}


def _inp(title: str, **kw: object) -> mi.IdentityInput:
    base: dict = {
        "source": "trendyol",
        "external_id": "1",
        "title": title,
        "brand_name": "Acme",
        "category_path": ("Elektronik", "Telefon", "Akıllı Cep Telefonu"),
    }
    base.update(kw)
    return mi.IdentityInput(**base)  # type: ignore[arg-type]


def _vals(**axes: str) -> dict[str, mi.Value]:
    out = {}
    for key, raw in axes.items():
        unit = "gb" if key in ("storage_gb", "ram_gb") else "ml"
        parsed = mi.parse_number(raw, unit)
        assert isinstance(parsed, mi.Value)
        out[key] = parsed
    return out


# --- Gercek 31 urun -----------------------------------------------------------------------------


def test_otuz_bir_urunun_durum_ve_dayanak_kilidi() -> None:
    assert len(BY_EXT) == 31
    statuses = {
        s: sum(1 for i in BY_EXT.values() if i.status == s) for s in ("resolved", "partial")
    }
    assert statuses == {"resolved": 11, "partial": 20}
    bases = [(i.model_code or {}).get("basis") for i in BY_EXT.values()]
    # productCode HICBIR yerde dogrulanmis MPN degil: en iyi durum "baslikla dogrulanan aday".
    assert set(bases) <= {
        "candidate_title_confirmed",
        "source_only",
        "numeric_only",
        "junk",
        None,
    }
    assert "verified" not in bases


def test_product_code_otomatik_mpn_sayilmaz() -> None:
    # Rakam-only kodlar (sira no / barkod benzeri) model kodu degildir.
    for ext in ("841178228", "84812163", "1125811795", "1130933591", "1200173266"):
        code = BY_EXT[ext].model_code
        assert code is not None and code["basis"] == "numeric_only" and code["value"] is None
        assert code["raw"] is not None  # ham deger korunur
    # Baslikla ortusen kod yalniz ADAY (title-confirmed); ortusmeyen source_only.
    assert BY_EXT["1218035552"].model_code["basis"] == "candidate_title_confirmed"  # type: ignore[index]
    assert BY_EXT["1218035552"].model_code["value"] == "B14WFK450XTREP1"  # type: ignore[index]
    assert BY_EXT["381790446"].model_code["basis"] == "source_only"  # type: ignore[index]


def test_product_group_id_esitlik_kaniti_degildir() -> None:
    for ident in BY_EXT.values():
        assert ident.family["equality"] == "not_proven"
    assert BY_EXT["985256821"].family["source_group_id"] == "750312515"
    # Ayni grup + farkli depolama = ayni urun degil.
    a = mi.build_identity(_inp("Acme X1 128GB", group_external_id="9", product_code="X1ABC"))
    b = mi.build_identity(_inp("Acme X1 256GB", group_external_id="9", product_code="X1ABC"))
    object.__setattr__(a, "configuration", {"storage_gb": "128gb"})
    object.__setattr__(b, "configuration", {"storage_gb": "256gb"})
    assert mi.compare(a, b)[0] != mi.SAME_VARIANT
    assert mi.compare(a, b)[0] == mi.DIFFERENT  # kod dogrulanmadi: model esitligi de yok


def test_konfigurasyon_kategoriye_gore_kimlik_belirleyen_eksenler() -> None:
    iphone = BY_EXT["985256821"]
    assert iphone.configuration == {"storage_gb": "256gb", "ram_gb": "12gb"}
    assert iphone.variant_axes["renk"] == ["silver"]  # renk varyant ekseni, konfigurasyonda degil
    laptop = BY_EXT["1218035552"]
    assert laptop.configuration["cpu_model"] == "14900hx"
    assert laptop.configuration["gpu"] == "nvidia geforce rtx 5060"
    assert (
        laptop.configuration["storage_gb"] == "512gb" and laptop.configuration["ram_gb"] == "16gb"
    )
    # TB -> GB, ayni kategoride farkli donanim ayri konfigurasyon.
    assert BY_EXT["1125811795"].configuration["storage_gb"] == "2000gb"
    assert BY_EXT["1130933591"].configuration["storage_gb"] == "4000gb"
    assert BY_EXT["1233316311"].configuration != laptop.configuration  # CYBORG != KATANA


def test_parfum_hacim_ve_konsantrasyon_kimlik_belirler() -> None:
    for ext in ("841178228", "971347342"):
        assert BY_EXT[ext].configuration == {"volume_ml": "50ml", "concentration": "edp"}
    assert mi.concentration_of("Acme Edt 50 ml") == "edt"
    assert mi.concentration_of("Acme Edp Edt Seti") is None  # celisen: tahmin edilmez


def test_varyantlar_ham_barkod_ve_dogrulanmis_gtin() -> None:
    levis = BY_EXT["1135777591"]
    assert len(levis.variants) == 13 and len(levis.gtins) == 13  # her beden/boy kendi GTIN'i
    assert all(v["barcode_raw"] and v["gtin"] for v in levis.variants)
    assert levis.variant_axes["beden"][0] == "32/30"
    iphone = BY_EXT["985256821"]  # UPC-A 195950638851 -> GTIN-14
    assert iphone.gtins == ["00195950638851"]
    # Kisitli dolasim oneki (200...) kimlik DEGIL: ham barkod saklanir, GTIN yok.
    tudors = BY_EXT["819588224"]
    assert tudors.gtins == [] and all(v["gtin_status"] == "restricted" for v in tudors.variants)
    assert tudors.variants[0]["barcode_raw"] == "2007004246234"
    # Kontrol basamagi hatali barkod: ham deger durur, gecersiz.
    dell = BY_EXT["1130933591"]
    assert dell.variants[0]["barcode_raw"] == "1628628485839"
    assert dell.variants[0]["gtin"] is None and dell.variants[0]["gtin_status"] == "invalid"
    # Barkodsuz varyant: kaynak kodu (itemNumber) yine saklanir.
    getir = BY_EXT["938076329"]
    assert len(getir.variants) == 9 and all(v["gtin_status"] == "absent" for v in getir.variants)
    assert all(v["item_number"] for v in getir.variants)


def test_belirsizlik_ve_durum_nedenleri_kaydedilir() -> None:
    assert BY_EXT["1218035552"].status == "resolved" and BY_EXT["1218035552"].uncertainties == []
    mac = BY_EXT["1125811795"]  # islemci modeli yok: tahmin edilmez
    assert mac.status == "partial" and "missing_axis:cpu_model" in mac.uncertainties
    assert "category_defining_axes_unknown" in BY_EXT["924131524"].uncertainties  # koltuk takimi
    assert "no_valid_gtin" in BY_EXT["819588224"].uncertainties
    assert "approximate_axis:capacity_l" in BY_EXT["72800976"].uncertainties  # aralik kovasi


# --- Karsilastirma: birlestirme degil, etiket -----------------------------------------------------


def _ident(title: str, config: dict[str, str], **kw: object) -> mi.SourceIdentity:
    ident = mi.build_identity(_inp(title, **kw))
    object.__setattr__(ident, "configuration", config)
    return ident


def test_farkli_donanim_hacim_konsantrasyon_birlestirilmez() -> None:
    code = {"product_code": "ABC123X", "category_path": ("Elektronik", "Telefon")}
    a = _ident("Acme ABC123X 128GB", {"storage_gb": "128gb"}, **code)
    b = _ident("Acme ABC123X 256GB", {"storage_gb": "256gb"}, **code)
    label, reasons = mi.compare(a, b)
    assert label == mi.SAME_MODEL_DIFFERENT_CONFIGURATION and "axis_differs:storage_gb" in reasons
    perf = {"category_path": ("Kozmetik & Kişisel Bakım", "Parfüm ve Deodorant")}
    edp = _ident("Acme Aura Edp 50 ml", {"volume_ml": "50ml", "concentration": "edp"}, **perf)
    edt = _ident("Acme Aura Edt 50 ml", {"volume_ml": "50ml", "concentration": "edt"}, **perf)
    assert mi.compare(edp, edt)[0] == mi.DIFFERENT
    big = _ident("Acme Aura Edp 100 ml", {"volume_ml": "100ml", "concentration": "edp"}, **perf)
    assert mi.compare(edp, big)[0] == mi.DIFFERENT


def test_gtin_model_kodu_ve_renk() -> None:
    a = _ident("Acme X ABC123X 128GB Siyah", {"storage_gb": "128gb"}, product_code="ABC123X")
    b = _ident("Acme X ABC123X 128GB Beyaz", {"storage_gb": "128gb"}, product_code="ABC123X")
    # Ayni dogrulanmis model kodu + ayni konfigurasyon: ayni model (renk varyant ekseni).
    assert mi.compare(a, b)[0] == mi.SAME_MODEL
    # Kod yalniz kaynaktan geliyorsa (basliktan dogrulanmadiysa) esitlik kaniti degildir.
    c = _ident("Acme X 128GB", {"storage_gb": "128gb"}, product_code="ZZZ999Q")
    d = _ident("Acme X 128GB", {"storage_gb": "128gb"}, product_code="ZZZ999Q")
    assert mi.compare(c, d)[0] == mi.UNCERTAIN
    # Ayni dogrulanmis GTIN: ayni varyant.
    object.__setattr__(c, "gtins", ["00195950638851"])
    object.__setattr__(d, "gtins", ["00195950638851"])
    assert mi.compare(c, d)[0] == mi.SAME_VARIANT
    # Marka farkli: asla ayni.
    other = _ident("Other X 128GB", {"storage_gb": "128gb"}, brand_name="Other")
    object.__setattr__(other, "gtins", ["00195950638851"])
    assert mi.compare(c, other)[0] == mi.CONFLICTING  # ayni GTIN ama marka celisiyor


def _with_gtin(ident: mi.SourceIdentity, gtin: str, **changes: object) -> mi.SourceIdentity:
    object.__setattr__(ident, "gtins", [gtin])
    for name, value in changes.items():
        object.__setattr__(ident, name, value)
    return ident


def test_ayni_gecerli_gtin_celisen_kanitlari_gecersiz_kilmaz() -> None:
    """GTIN BICIM dogrulamasi urun kimligi dogrulamasi degildir: celiskide same_variant yok."""
    gtin = "00195950638851"
    base = {"category_path": ("Elektronik", "Telefon")}
    clean_a = _with_gtin(_ident("Acme P1 128GB", {"storage_gb": "128gb"}, **base), gtin)
    clean_b = _with_gtin(_ident("Acme P1 128GB", {"storage_gb": "128gb"}, **base), gtin)
    assert mi.compare(clean_a, clean_b)[0] == mi.SAME_VARIANT  # celiski yok
    cases = {
        "axis_differs:storage_gb": _with_gtin(
            _ident("Acme P1 256GB", {"storage_gb": "256gb"}, **base), gtin
        ),
        "brand_differs": _with_gtin(
            _ident("Other P1 128GB", {"storage_gb": "128gb"}, brand_name="Other", **base), gtin
        ),
        "model_code_differs": _with_gtin(
            _ident(
                "Acme P2 ZZZ999Q 128GB", {"storage_gb": "128gb"}, product_code="ZZZ999Q", **base
            ),
            gtin,
        ),
        "variant_axis_differs:renk": _with_gtin(
            _ident("Acme P1 128GB", {"storage_gb": "128gb"}, **base),
            gtin,
            variant_axes={"renk": ["beyaz"]},
        ),
        "main_product_vs_accessory": _with_gtin(
            _ident("Acme P1 icin Kilif", {"storage_gb": "128gb"}, **base),
            gtin,
            compatibility={"devices": ["Apple"], "main_product": False},
        ),
    }
    object.__setattr__(clean_a, "variant_axes", {"renk": ["siyah"]})
    object.__setattr__(
        clean_a,
        "model_code",
        {"value": "ABC123X", "raw": "ABC123X", "basis": mi.CODE_TITLE_CONFIRMED},
    )
    for expected, other in cases.items():
        label, reasons = mi.compare(clean_a, other)
        assert label == mi.CONFLICTING, (expected, label, reasons)
        assert expected in reasons or expected == "model_code_differs"
        assert "gtin_format_valid_not_identity_proof" in reasons
        assert label != mi.SAME_VARIANT
    # Varyant etiketi celisiyor: ayni GTIN iki farkli bedene bagli.
    va = (mi.VariantInput("1", gtin, gtin, "M"),)
    vb = (mi.VariantInput("2", gtin, gtin, "XL"),)
    a = mi.build_identity(_inp("Acme Tisort", variants=va))
    b = mi.build_identity(_inp("Acme Tisort", variants=vb))
    label, reasons = mi.compare(a, b)
    assert label == mi.CONFLICTING and "variant_label_differs" in reasons


def test_paket_duzeyi_gtin_tek_urun_esitligi_degildir() -> None:
    # GTIN-14 paket gostergesi 1: koli; ayni koli kodu tek urun/varyant esitligi kanitlamaz.
    box = "10195950638858"
    va = (mi.VariantInput("1", box, box, None),)
    a = mi.build_identity(_inp("Acme P1", variants=va))
    b = mi.build_identity(_inp("Acme P1", variants=va))
    assert a.gtins == [box]
    assert mi.compare(a, b) == (mi.UNCERTAIN, ["package_level_gtin_not_single_unit"])


def test_ayni_grup_tek_basina_kanit_degil() -> None:
    a = _ident("Acme A", {}, group_external_id="5")
    b = _ident("Acme B", {}, group_external_id="5")
    label, reasons = mi.compare(a, b)
    assert label == mi.UNCERTAIN and reasons == ["same_source_group_not_proof"]


def test_ana_urun_ve_uyumluluk_cihazi_ayrilir() -> None:
    case = mi.build_identity(
        _inp("Spigen iPhone 15 için Şeffaf Kılıf", category_path=("Aksesuar", "Telefon Kılıfı"))
    )
    assert case.compatibility["main_product"] is False
    assert "Apple" in case.compatibility["devices"]
    assert "compatibility_target_in_title" in case.uncertainties
    phone = BY_EXT["985256821"]
    assert phone.compatibility["main_product"] is True and phone.compatibility["devices"] == []


def test_ayni_gtin_farkli_varyantlarda_celiskidir() -> None:
    variants = (
        mi.VariantInput("1", "8680518498036", "8680518498036", "S"),
        mi.VariantInput("2", "8680518498036", "8680518498036", "M"),
    )
    ident = mi.build_identity(_inp("Acme Tisort", variants=variants))
    assert ident.status == "ambiguous" and "same_gtin_different_variants" in ident.uncertainties


# --- DB: yazma, tekrar kosu, geri alma, yerel kilidi, urunlere dokunmama (0147) -------------

TAG = "mi-test"


@pytest.mark.integration
def test_kimlik_yazilir_idempotent_geri_alinir_ve_urunler_degismez(world) -> None:  # noqa: F811
    rows = ROWS[:6]
    with _owner() as conn, conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM product_identity")
        pid_before = cur.fetchone()[0]  # type: ignore[index]
        cur.execute("SELECT count(*) FROM product")
        product_before = cur.fetchone()[0]  # type: ignore[index]
    with _owner() as conn:
        counts = run.apply_rows(conn, rows)
    assert counts.written == 6 and counts.skipped_unbound == counts.skipped_partial == 0
    with _owner() as conn:
        assert run.apply_rows(conn, rows).written == 0  # tekrar kosu degistirmez
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT external_id, status, model_code_basis, gtins, resolver_version "
            "FROM source_product_identity WHERE source = 'trendyol' ORDER BY external_id"
        )
        stored = {r[0]: r for r in cur.fetchall()}
        assert len(stored) == 6
        first = ROWS[0].inp.external_id
        assert stored[first][4] == mi.RESOLVER_VERSION
        cur.execute("SELECT count(*) FROM product_identity")
        assert cur.fetchone()[0] == pid_before  # type: ignore[index]  # product_identity'ye yazilmaz
        cur.execute("SELECT count(*) FROM product")
        assert cur.fetchone()[0] == product_before  # type: ignore[index]
    # Farkli surum satirina dokunmayan, kapsamli geri alma.
    with _owner() as conn:
        assert run.undo(conn, resolver_version=mi.RESOLVER_VERSION + 50) == 0
        assert run.undo(conn, resolver_version=mi.RESOLVER_VERSION) == 6
    with _owner() as conn, conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM source_product_identity WHERE source = 'trendyol'")
        assert cur.fetchone()[0] == 0  # type: ignore[index]


@pytest.mark.integration
def test_yazma_yalniz_yerel_ve_tablo_kisitlari(world) -> None:  # noqa: F811
    class Remote:
        class info:  # noqa: N801
            host = "db.example.com"

    with pytest.raises(NotLocalError):
        run.apply_rows(Remote(), ROWS[:1])  # type: ignore[arg-type]
    with pytest.raises(NotLocalError):
        run.undo(Remote(), resolver_version=1)  # type: ignore[arg-type]
    # Uretim yazimi genel kilit degil: acik izin ve en fazla 50 urun.
    run._guard_write(Remote(), run.PRODUCTION_MAX_ROWS, True)  # type: ignore[arg-type]
    with pytest.raises(NotLocalError):
        run._guard_write(Remote(), run.PRODUCTION_MAX_ROWS + 1, True)  # type: ignore[arg-type]
    insert = """INSERT INTO source_product_identity
                    (source, external_id, status, resolver_version, observed_at, gtins)
                VALUES ('trendyol', 'mi-test-1', %s, 1, now(), %s)"""
    for bad in (("bogus", []), ("partial", ["123"])):
        with _owner() as conn, conn.cursor() as cur, pytest.raises(psycopg.errors.CheckViolation):
            cur.execute(insert, bad)


def _linked_product(world, key: str, unbound: bool = False) -> str:  # noqa: F811
    """Kaynak teklif + urun (baglanti kurulu) ya da yalniz teklif (baglanti yok)."""
    from test_classify_source_id import _product

    pid, ext = _product(world, key)
    if unbound:
        with _owner() as conn, conn.cursor() as cur:
            cur.execute("UPDATE product SET source_offer_id = NULL WHERE id = %s", (pid,))
    return ext


def _row_for(ext: str, **kw: object) -> run.Row:
    inp = mi.IdentityInput(
        source="trendyol",
        external_id=ext,
        title=str(kw.pop("title", "Acme Telefon 128GB")),
        brand_name="Acme",
        category_path=("Elektronik", "Telefon", "Akıllı Cep Telefonu"),
        slicing={"Internal Memory": "128 GB", "DsmColor": "Siyah"},
        variants=tuple(kw.pop("variants", ())),  # type: ignore[arg-type]
        attributes=_vals(storage_gb="128 GB", ram_gb="4 GB"),
    )
    return run.Row(None, None, inp, bound=kw.pop("bound", True))  # type: ignore[arg-type]


@pytest.mark.integration
def test_baglanamayan_kaynak_yazilmaz_ve_urun_teklif_degismez(world) -> None:  # noqa: F811
    ok = _linked_product(world, "mi-bound")
    orphan = _linked_product(world, "mi-orphan", unbound=True)
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT md5(string_agg(id::text||title||coalesce(brand_id::text,''),',')) FROM product"
        )
        products_before = cur.fetchone()[0]  # type: ignore[index]
        cur.execute(
            "SELECT md5(string_agg(id::text||external_id||coalesce(product_id::text,''),',')) "
            "FROM offer"
        )
        offers_before = cur.fetchone()[0]  # type: ignore[index]
    rows = [_row_for(ok), _row_for(orphan, bound=False)]
    with _owner() as conn:
        counts = run.apply_rows(conn, rows)
    assert (counts.written, counts.skipped_unbound) == (1, 1)
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT external_id FROM source_product_identity WHERE external_id LIKE 'sid-test-mi-%'"
        )
        assert [r[0] for r in cur.fetchall()] == [ok]
        cur.execute(
            "SELECT md5(string_agg(id::text||title||coalesce(brand_id::text,''),',')) FROM product"
        )
        assert cur.fetchone()[0] == products_before  # type: ignore[index]
        cur.execute(
            "SELECT md5(string_agg(id::text||external_id||coalesce(product_id::text,''),',')) "
            "FROM offer"
        )
        assert cur.fetchone()[0] == offers_before  # type: ignore[index]
    with _owner() as conn:
        run.undo(conn, resolver_version=mi.RESOLVER_VERSION)


@pytest.mark.integration
def test_kismi_kimlik_onceki_kaydi_ezmez_ve_varyantlar_satirda_kalir(world) -> None:  # noqa: F811
    ext = _linked_product(world, "mi-partial")
    variants = tuple(
        mi.VariantInput(str(i), f"868051849803{i}", None, label)
        for i, label in enumerate(("S", "M", "L", "XL"), start=1)
    )
    with _owner() as conn:
        assert run.apply_rows(conn, [_row_for(ext, variants=variants)]).written == 1
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT jsonb_array_length(variants), configuration FROM source_product_identity "
            "WHERE external_id = %s",
            (ext,),
        )
        rich = cur.fetchone()
    assert rich[0] == 4  # varyantlar bu kaynak urunun satirinda; urun duzeyine tasinmadi
    assert set(rich[1]) == {"storage_gb", "ram_gb"}
    # Eksik/kismi yeni gozlem (varyant yok): onceki kayit korunur.
    with _owner() as conn:
        counts = run.apply_rows(conn, [_row_for(ext)])
    assert (counts.written, counts.skipped_partial) == (0, 1)
    with _owner() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT jsonb_array_length(variants) FROM source_product_identity "
            "WHERE external_id = %s",
            (ext,),
        )
        assert cur.fetchone()[0] == 4  # type: ignore[index]
    # Insan incelemesiyle (`accept_shrink`) kabul edilir.
    with _owner() as conn:
        assert run.apply_rows(conn, [_row_for(ext)], accept_shrink=True).written == 1
    with _owner() as conn:
        run.undo(conn, resolver_version=mi.RESOLVER_VERSION)
