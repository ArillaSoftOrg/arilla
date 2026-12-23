"""Negatif eslesme kural seti: urun rolu ve aday madenciligi (karar 0225)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from search_rules.mine import TitleRow, mine_type
from search_rules.roles import CompiledSetError, product_role, role_set, rule_head, title_head

FIXTURE = Path(__file__).resolve().parents[3] / "docs" / "eval-data" / "rule-head-parity.json"


@pytest.fixture(scope="module")
def fixture() -> dict:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def roles(fixture: dict):
    return role_set(7, {"schema": 1, "product_role": fixture["product_role"]})


def test_rule_head_matches_typescript(fixture: dict) -> None:
    """TS `ruleHead` ile ayni asil ad (fikstur TS testinde uretilir ve denetlenir)."""
    strip = fixture["strip"]
    mismatches = [
        (case["title"], case["head"], rule_head(case["title"], strip))
        for case in fixture["heads"]
        if rule_head(case["title"], strip) != case["head"]
    ]
    assert mismatches == []


def test_title_head_drops_bundle_and_gift() -> None:
    assert title_head("Apple iPhone 15 + Kılıf Hediyeli").strip() == "apple iphone 15"
    assert title_head("Sony Headphones with Carrying Case") == "sony headphones"


@pytest.mark.parametrize(
    ("title", "role", "host", "cls"),
    [
        ("Süpürge Hortumu Philips Uyumlu 1,5 m", 2, "vacuum", "hose"),
        ("Staubsaugerbeutel 10 Stück für Bosch", 3, "vacuum", "dust_bag"),
        ("Parfüm Numune Şişesi 2 ml 10 Adet", 4, "perfume", "sample"),
        ("Koltuk Örtüsü Likralı Üçlü", 6, "sofa", "slipcover"),
        ("iPhone 15 Uyumlu Silikon Kılıf", 1, None, "case"),
        ("Robot Süpürge Yedek Filtre Seti", 2, "vacuum", "filter"),
    ],
)
def test_accessory_titles_get_role(
    roles, title: str, role: int, host: str | None, cls: str
) -> None:
    found = product_role(title, roles)
    assert found is not None
    assert (found.role, found.host_type, found.class_id) == (role, host, cls)


@pytest.mark.parametrize(
    "title",
    [
        "Philips Dikey Şarjlı Süpürge 25000 Pa",
        "Filtresi Yıkanabilir Dikey Süpürge",
        "Cordless Vacuum Cleaner 25000Pa Washable Filter Handheld",
        "Apple iPhone 15 + Kılıf Hediyeli",
        "Deri Omuz Çantası Kadın",
        "Paslanmaz Çelik Su Şişesi 750 ml",
        "Keten Masa Örtüsü 140x180",
        "La Roche Posay Güneş Koruyucu Krem SPF50",
    ],
)
def test_main_products_have_no_role(roles, title: str) -> None:
    """Sorgusuz rolde 'sinif var, tur yok' kaniti kullanilmaz: canta/sise/ortu ana urun kalir."""
    assert product_role(title, roles) is None


def test_compiled_set_errors() -> None:
    with pytest.raises(CompiledSetError):
        role_set(1, {"schema": 2})
    with pytest.raises(CompiledSetError):
        role_set(1, {"schema": 1, "product_role": {"rules": [{"class_kind": "unknown"}]}})


def test_mine_finds_type_adjacent_cheap_compat_terms(fixture: dict) -> None:
    import re

    vacuum = next(t for t in fixture["product_role"]["types"] if t["type_id"] == "vacuum")
    rows: list[TitleRow] = []
    pid = 0
    for i in range(40):
        pid += 1
        rows.append(TitleRow(pid, f"Dikey Süpürge Model {i} 25000 Pa", 400_000 + i))
    for i in range(25):
        pid += 1
        rows.append(TitleRow(pid, f"Süpürge Motoru Philips Uyumlu Tip {i}", 30_000))
    for i in range(20):
        pid += 1
        rows.append(TitleRow(pid, f"Süpürge Hortumu Uyumlu {i}", 15_000))
    out = mine_type(
        "vacuum",
        re.compile(vacuum["pattern"]),
        rows,
        frozenset({"hortum"}),
        fixture["strip"],
        min_support=10,
    )
    surfaces = [c.surface for c in out]
    assert "motoru" in surfaces
    top = next(c for c in out if c.surface == "motoru")
    assert top.lang == "tr"
    assert top.stats["support"] == 25
    assert top.stats["price_ratio"] < 0.2
    # Bilinen yuzey ("hortum...") ve ana urun ozellik sozu ("model") onerilmez.
    assert "model" not in surfaces
    assert not any(s.startswith("hortum") for s in surfaces)


def test_mine_skips_brands_modifiers_and_other_currencies(fixture: dict) -> None:
    """Uretim kosusu (29 Kas) gurultusu: marka ("samsung"), tek basina niteleyici ("main"),
    karisik para birimi fiyat oranini bozmasin."""
    import re

    vacuum = next(t for t in fixture["product_role"]["types"] if t["type_id"] == "vacuum")
    rows: list[TitleRow] = []
    pid = 0
    for i in range(40):
        pid += 1
        rows.append(TitleRow(pid, f"Vacuum Cleaner Pro {i} 25000Pa", 450_000, "TRY"))
    for i in range(30):
        pid += 1
        rows.append(TitleRow(pid, f"Vacuum Main Brush for Dyson V{i}", 20_000, "TRY"))
    for i in range(30):
        pid += 1
        rows.append(TitleRow(pid, f"Vacuum Samsung Compatible Part {i}", 900, "USD"))
    out = mine_type(
        "vacuum",
        re.compile(vacuum["pattern"]),
        rows,
        frozenset(),
        fixture["strip"],
        min_support=10,
        brands=frozenset({"samsung"}),
    )
    surfaces = {c.surface: c for c in out}
    assert "main brush" in surfaces
    assert "main" not in surfaces
    assert not any("samsung" in s for s in surfaces)
    assert "cleaner" not in surfaces
    # Fiyat orani yalniz TRY tekliflerinden: 20.000 / ust ceyrek 450.000.
    assert surfaces["main brush"].stats["price_ratio"] < 0.1


def test_known_brand_words_cover_production_noise() -> None:
    """Uretim kosusunda (30 Kas) oneriye giren markalar listede; urun turu sozleri degil."""
    from search_rules.run import known_brand_words

    words = known_brand_words()
    assert {"samsung", "xiaomi", "redmi", "apple", "iphone"} <= words
    assert "watch" not in words
