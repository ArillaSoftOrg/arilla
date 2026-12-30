"""Urun turu + alt kategori uygunlugu: canli koleksiyonlarda gorulen yanlis eslesmeler.

Basliklar 2026-12-30 icerik denetiminde yayindaki koleksiyonlardan alindi (bazilari
kisaltildi); kategoriler urunlerin o anki `category.path` degeridir (yanlis siniflamalar
dahil). Her "giremez" satiri bir regresyondur; "girmeli" satirlari dogru urunlerin yeni
kurallarla elenmedigini sabitler.
"""

from __future__ import annotations

import pytest

from curate.profiles import BY_SLUG
from curate.selection import (
    Candidate,
    Profile,
    Slot,
    score_candidate,
    select_diverse,
    slot_allows_category,
)
from curate.trends import category_filter

SKIN = "saglik-kozmetik/kozmetik/cilt-bakimi"
MAKEUP = "saglik-kozmetik/kozmetik/makyaj"
PARFUM = "saglik-kozmetik/kozmetik/parfum"
TEKSTIL = "ev-yasam/ev-tekstili"
CANTA = "moda/canta/omuz-cantasi"
LAPTOP = "elektronik/bilgisayar/dizustu"

REJECTED: list[tuple[str, str, str | None]] = [
    # kelime parcasi
    ("havalar-sogurken", "Ray-Ban Polarize Unisex Güneş Gözlüğü", "moda/aksesuar/gunes-gozlugu"),
    ("kyk-odasinin-olmazsa-olmazlari", "Ankarall Siyah Havlupan 50x100cm", TEKSTIL),
    ("yeni-eve-cikanlar-icin", "Toprak Beyaz Havlupan Radyatör", TEKSTIL),
    ("ogrenci-evi-kurtaricilari", "Eca Krom Havlupan Havlu Kurutucu Radyatör", TEKSTIL),
    ("kyk-odasinin-olmazsa-olmazlari", "Kalorifer Peteği Radyatör Prujör Petek Havlu", TEKSTIL),
    ("kyk-odasinin-olmazsa-olmazlari", "Doğal Pamuklu Temizlik Havlusu 50 li", TEKSTIL),
    ("kahve-kosesi-kuruyoruz", "Asus V600 Ryzen 7 W11 Pro Bilgisayar", "elektronik/bilgisayar"),
    ("kahve-kosesi-kuruyoruz", "adidas Futbol Topu Dünya Kupası FIFA Club World", None),
    ("nisan-ve-davet-elbiseleri", "Nişantaşı Shoes Kahve Kadın Topuklu Bot", "moda/ayakkabi"),
    ("havalar-sogurken", "Tayt Vegas Eldivenli Elbise", "moda/kadin-giyim/elbise"),
    ("sahile-giderken", "IKEA Yapay Çiçek Güneş Şapkası 55cm", "ev-yasam/dekorasyon"),
    # baslikta kelime geciyor ama urun turu baska
    ("yagmurlu-gunler-icin", "12 Kişilik Şişme Kamp Çadırı Su Geçirmez",
     "spor-outdoor/kamp-outdoor"),
    ("kis-gelmeden-al", "Şişme Çadır 6 Kişilik Tenteli", "spor-outdoor/kamp-outdoor"),
    ("ise-donus-kombinleri", "600D Oxford Kamp Çadırı", "spor-outdoor/kamp-outdoor"),
    ("kazak-mevsimi-basladi", "Kadın Deri Örgülü Uzun Chelsea Bot", "moda/ayakkabi/bot"),
    ("kazak-mevsimi-basladi", "Hotiç Örgü Bantlı İnce Topuklu Stiletto", "moda/ayakkabi/topuklu"),
    ("bordo-geri-dondu", "Domyos Pilates Bandı Bordo 4kg", "spor-outdoor/fitness"),
    ("tatile-cikmadan-once", "Prima Mayo Bez 5-6 Numara 10 Adet", "moda/kadin-giyim/mayo-bikini"),
    ("sahile-giderken", "Prima Mayo Bez 5-6 Numara 10 Adet", "moda/kadin-giyim/mayo-bikini"),
    ("sahile-giderken", "Tutku 12'li Bikini Külot Kombin", "moda"),
    ("tatile-cikmadan-once", "Dyson Tasarımı Airwrap Seyahat Çantası", "moda/canta"),
    ("hafta-sonu-kacamagi", "DysCase Airwrap Çantası Saç Şekillendiriciler İçin", "moda/canta"),
    ("tatile-cikmadan-once", "IKEA Siyah Yemek Çantası Seyahat ve İş Kullanımı", "moda/canta"),
    ("okula-donus-listesi", "PcKolik Okul V1 Ryzen 5 Oem Paket Kasa", "elektronik/bilgisayar"),
    ("okula-donus-listesi", "Vicco Okul Öncesi Spor Ayakkabı", "moda/ayakkabi/spor-ayakkabi"),
    ("okula-donus-listesi", "Hadron F Klavye Okullar İçin Uygundur",
     "elektronik/bilgisayar/klavye-mouse"),
    ("her-gun-giyilecekler", "Vicco İlk Adım Kot Sneaker", "moda/ayakkabi/spor-ayakkabi"),
    ("kuru-ciltlere-son", "Nemlendirici Etkili Vücut Spreyi 200ml", PARFUM),
    ("kuru-ciltlere-son", "OleaDerma Nemlendiricili Kolonya", PARFUM),
    ("kuru-ciltlere-son", "Nemlendirici Parlak Ruj Sheer Up Lipstick", MAKEUP),
    ("kuru-ciltlere-son", "Hyalüronik Asit ve Besleyici Yağ Ruj", SKIN),
    ("cam-gibi-bir-cilt", "Prima Aqua Soft Islak Havlu Mendil 3'lü",
     "saglik-kozmetik/kisisel-bakim"),
    ("cam-gibi-bir-cilt", "Elseve Hyaluronic Nem Maskesi 300ml",
     "saglik-kozmetik/kozmetik/sac-bakimi"),
    ("cildi-isil-isil-yapanlar", "Bare Vanilla Işıltılı Mini Vücut Spreyi", PARFUM),
    ("5-dakikada-hazir", "Ihlamur & Pudramsı Vücut Spreyi 100ml", PARFUM),
    ("gunes-lekelerine-karsi", "12 Renk Neon Yağlı Göz Kalemi Seti Yoğun Pigment", MAKEUP),
    ("cantadan-eksik-olmayanlar", "Tease Seyahat Boy Vücut Spreyi", PARFUM),
    ("kyk-odasinin-olmazsa-olmazlari", "Deerma Koltuk ve Halı Yıkama Makinesi", TEKSTIL),
    ("evi-daha-pahali-gosteren-seyler", "Kiwi Profesyonel Halı Yıkama Makinesi", TEKSTIL),
    ("evi-daha-pahali-gosteren-seyler", "IKEA Stopp Halı Kaydırmazı", TEKSTIL),
    ("evi-daha-pahali-gosteren-seyler", "IKEA Spatula Seti Doğal Ahşap",
     "ev-yasam/mutfak/mutfak-gerecleri"),
    ("kucuk-eve-buyuk-fikirler", "Şarjlı Katlanabilir Mini Fan",
     "ev-yasam/ev-aletleri/kucuk-ev-aletleri"),
    ("ogrenci-evi-kurtaricilari", "Paşabahçe Borcam Dikdörtgen Tepsi",
     "ev-yasam/mutfak/pisirme-gerecleri"),
    ("masa-basinda-daha-keyifli", "ASUS Vivobook 15 Intel Core 5 W11 + Mouse", LAPTOP),
    ("masa-basinda-daha-keyifli", "intel i3 Klavye + Mouse + Wifi Alıcılı Bilgisayar",
     "elektronik/bilgisayar"),
    ("mezuniyet-icin-ne-giyilir", "Kadın Deri Postal Bot Kalın Topuklu", "moda/ayakkabi/bot"),
    ("ofisten-aksam-yemegine", "Kadın Yağmur Botu Kısa Topuklu", "moda/ayakkabi/bot"),
    ("nisan-ve-davet-elbiseleri", "Uzun Elbise Çiçekli Yazlık Tesettür", "moda/kadin-giyim/elbise"),
    ("mezuniyet-icin-ne-giyilir", "Polo Yaka Triko Midi Elbise", "moda/kadin-giyim/elbise"),
    ("ofisten-aksam-yemegine", "Su Geçirmez Deri Bel ve Omuz Çantası", CANTA),
    ("ise-donus-kombinleri", "Su Geçirmez Çapraz Askılı Bel ve Omuz Çantası", CANTA),
    # yedek parca / tamir kiti / baglanti aksesuari
    ("kahve-kosesi-kuruyoruz", "Kahve Makinesi İçin Uyumlu Konnektör", None),
    ("ogrenci-evi-kurtaricilari", "Dikey Süpürge Borusu Tamir Kiti", None),
    ("kyk-odasinin-olmazsa-olmazlari", "Yüzey Temizleme Havlusu 100'lü", None),
    # olumsuzlanan ifade ve guzellik aleti
    ("gozenek-gorunumune-karsi", "Vücut Kremi Gözenekleri Tıkamayan Formül", SKIN),
    ("sivilceye-karsi-favoriler", "Siyah Nokta Sivilce Komedon Aleti", SKIN),
    ("uygun-fiyatli-guzellik-favorileri", "Makyaj Süngeri Fondöten İçin", MAKEUP),
    # koleksiyon amaci
    ("hafta-sonu-kacamagi", "Kadın Mini Omuz Çantası", CANTA),
    ("kucuk-eve-buyuk-fikirler", "Katlanır Bahçe Şezlong Masa", "ev-yasam/mobilya"),
    ("okula-donus-listesi", "TYT Biyoloji Defter Video Destekli", None),
    # ev: malzeme kelimesi tek basina urunu kabul ettirmez
    ("evi-daha-pahali-gosteren-seyler", "Ahşap Spatula Seti Bambu",
     "ev-yasam/mutfak/mutfak-gerecleri"),
    ("evi-daha-pahali-gosteren-seyler", "Seramik Tealight Mumluk", "ev-yasam/dekorasyon"),
    ("evi-daha-pahali-gosteren-seyler", "Duş Perdesi Halkası Seti", TEKSTIL),
    ("evi-daha-pahali-gosteren-seyler", "Büyüteçli Makyaj Aynası Ahşap", None),
    ("evi-daha-pahali-gosteren-seyler", "Akıllı Robot Süpürge Halı Tanıma Lambader", None),
    # plaj: sehir giyimi ve topuklu ayakkabi acik kapatmaz
    ("sahile-giderken", "Kadın Siyah Şort Etek", "moda/kadin-giyim/alt-giyim"),
    ("sahile-giderken", "Kadın Kumaş Pantolon", "moda/kadin-giyim/alt-giyim"),
    ("sahile-giderken", "Dolgu Topuklu Sandalet", "moda/ayakkabi"),
    # davet kaniti olmayan elbise
    ("nisan-ve-davet-elbiseleri", "Kadın Siyah Midi Elbise", "moda/kadin-giyim/elbise"),
    # kategorisiz ve belirsiz / konu disi
    ("yeni-eve-cikanlar-icin", "Orijinal Futbol Topu Halı Saha", None),
    ("her-gun-giyilecekler", "Kot Görünümlü Kedi Yatağı", None),
    ("her-gun-giyilecekler", "Basic Kedi Tişörtü", None),
    ("ise-donus-kombinleri", "Siyah Model 4021", None),
]  # fmt: skip

ACCEPTED: list[tuple[str, str, str | None]] = [
    ("kyk-odasinin-olmazsa-olmazlari", "Pamuklu El ve Yüz Havlusu 50x90", TEKSTIL),
    ("yeni-eve-cikanlar-icin", "Bambu Banyo Havlusu Seti", TEKSTIL),
    ("kahve-kosesi-kuruyoruz", "Karaca Türk Kahve Makinesi", None),
    ("kahve-kosesi-kuruyoruz", "Sinbo Elektrikli Cezve", None),
    ("kahve-kosesi-kuruyoruz", "Seramik Kahve Fincanı", "ev-yasam/mutfak/sofra"),
    ("yagmurlu-gunler-icin", "Kadın Uzun Trençkot", "moda/kadin-giyim/dis-giyim"),
    ("yagmurlu-gunler-icin", "Su Geçirmez Sırt Çantası", "moda/canta/sirt-cantasi"),
    ("kazak-mevsimi-basladi", "Kadın Boğazlı Kazağı", "moda/kadin-giyim/ust-giyim"),
    ("havalar-sogurken", "Erkek Şişme Mont", "moda/erkek-giyim/dis-giyim"),
    ("havalar-sogurken", "Erkek Polar Sweatshirt Ceket", "moda"),
    ("sahile-giderken", "Kadın Siyah Mayosu", "moda/kadin-giyim/mayo-bikini"),
    ("hafta-sonu-kacamagi", "Deri Çapraz Askılı Omuz Çantası", CANTA),
    ("kuru-ciltlere-son", "Seramidli Nemlendirici Krem", SKIN),
    ("kuru-ciltlere-son", "Hyaluronik Asit Serumu", SKIN),
    ("makyajsiz-guzel-gorun", "Tinted Moisturizer SPF 50", SKIN),
    ("gunes-lekelerine-karsi", "Leke Karşıtı BB Krem SPF50", MAKEUP),
    (
        "masa-basinda-daha-keyifli",
        "Kablosuz Mekanik Klavye Mouse Seti",
        "elektronik/bilgisayar/klavye-mouse",
    ),
    ("nisan-ve-davet-elbiseleri", "Saten Abiye Elbise", "moda/kadin-giyim/elbise"),
    # yanlis siniflanmis ("Bisiklet Yaka") urun kategori yuzunden elenir: bilinen sinir
    ("mezuniyet-icin-ne-giyilir", "Kadın İnce Topuklu Stiletto", "moda/ayakkabi/topuklu"),
    ("kis-gelmeden-al", "Kadın Deri Postal Bot", "moda/ayakkabi/bot"),
    # "su gecirmez" tek basina dislama degildir
    ("ofisten-aksam-yemegine", "Su Geçirmez Kadın Omuz Çantası", CANTA),
    ("ise-donus-kombinleri", "Su Geçirmez Deri Evrak Çantası", CANTA),
    # ev: malzeme kelimesi sart degil
    ("evi-daha-pahali-gosteren-seyler", "Metal Ayaklı Lambader", "ev-yasam/aydinlatma"),
    ("evi-daha-pahali-gosteren-seyler", "Cam Vazo 17 cm", "ev-yasam/dekorasyon"),
    ("evi-daha-pahali-gosteren-seyler", "Kırlent Kılıfı 50x50", TEKSTIL),
    ("hafta-sonu-kacamagi", "Unisex Sweatshirt", "moda/erkek-giyim/ust-giyim"),
    ("sahile-giderken", "Polarize Güneş Gözlüğü", "moda/aksesuar/gunes-gozlugu"),
    # davet: "davet" kelimesi zorunlu degil
    ("nisan-ve-davet-elbiseleri", "Kadın Gece Elbisesi", "moda/kadin-giyim/elbise"),
    ("nisan-ve-davet-elbiseleri", "Payetli Kokteyl Elbise", "moda/kadin-giyim/elbise"),
    ("nisan-ve-davet-elbiseleri", "Tül Detaylı Midi Elbise", "moda/kadin-giyim/elbise"),
    # kategorisiz ama turu baslikta kesin
    ("her-gun-giyilecekler", "%100 Pamuk Basic Tişört", None),
    ("kot-her-yerde", "Yüksek Bel Straight Jean Pantolon", None),
    ("5-dakikada-hazir", "Mat Ruj 111 Soft Kiss", None),
]


def _check(slug: str, title: str, path: str | None) -> bool:
    candidate = Candidate(1, title, None, path, "m1", 10_000, 1)
    return score_candidate(BY_SLUG[slug], candidate) is not None


@pytest.mark.parametrize(("slug", "title", "path"), REJECTED)
def test_known_false_match_is_rejected(slug: str, title: str, path: str | None):
    assert not _check(slug, title, path), f"{slug}: {title}"


@pytest.mark.parametrize(("slug", "title", "path"), ACCEPTED)
def test_correct_product_is_kept(slug: str, title: str, path: str | None):
    assert _check(slug, title, path), f"{slug}: {title}"


# --- kapi davranisi ----------------------------------------------------------------


def test_theme_word_alone_is_not_enough():
    profile = Profile("t", core=("kahve",), slots=(Slot(("fincan",), ("ev-yasam/mutfak",)),))
    cup = Candidate(1, "Kahve Fincanı", None, "ev-yasam/mutfak/sofra", "m", 1, 1)
    bag = Candidate(2, "Kahve Rengi Çanta", None, "moda/canta", "m", 1, 1)
    assert score_candidate(profile, cup) is not None
    assert score_candidate(profile, bag) is None


def test_brand_text_does_not_provide_the_product_type():
    profile = Profile("t", slots=(Slot(("polo yaka",), ("moda",)),))
    candidate = Candidate(1, "Lacivert Elbise", "Polo Yaka Store", "moda", "m", 1, 1)
    assert score_candidate(profile, candidate) is None


def test_slot_category_accepts_descendants_and_coarse_ancestors_only():
    slot = Slot(("kazak",), ("moda/kadin-giyim/ust-giyim",))
    assert slot_allows_category(slot, "moda/kadin-giyim/ust-giyim/kazak")
    assert slot_allows_category(slot, "moda")  # kaba siniflama
    assert not slot_allows_category(slot, "moda/kadin-giyim/alt-giyim")
    assert not slot_allows_category(slot, None)
    assert slot_allows_category(Slot(("cezve",), ("ev-yasam",), uncategorized=True), None)


def test_sql_category_filter_covers_descendants_and_ancestors():
    params = category_filter(
        Profile("t", slots=(Slot(("kazak",), ("moda/kadin-giyim/ust-giyim",)),))
    )
    assert params["categories"] == [
        "moda/kadin-giyim/ust-giyim",
        "moda/kadin-giyim/ust-giyim/%",
    ]
    assert params["ancestors"] == ["moda", "moda/kadin-giyim"]
    assert params["uncategorized"] is False and params["any_category"] is False


def test_profile_without_enough_fit_products_is_not_backfilled():
    profile = BY_SLUG["kyk-odasinin-olmazsa-olmazlari"]
    items = [
        Candidate(1, "Pamuklu Banyo Havlusu", None, TEKSTIL, "m1", 10_000, 1),
        Candidate(2, "Siyah Havlupan Radyatör", None, TEKSTIL, "m2", 10_000, 1),
        Candidate(3, "Temizlik Havlusu 50 li", None, TEKSTIL, "m3", 10_000, 1),
    ]
    scored = [s for c in items if (s := score_candidate(profile, c)) is not None]
    assert [s.candidate.product_id for s in select_diverse(profile, scored)] == [1]


def test_single_type_collection_is_not_halved_by_the_subcategory_cap():
    words = ["ala", "bere", "cilek", "dere", "elma", "fidan", "gul", "hasir", "isik", "jale",
             "kaya", "lale", "mese", "nar"]  # fmt: skip
    profile = BY_SLUG["kuru-ciltlere-son"]
    items = [
        Candidate(i, f"Nemlendirici Krem {w} {w}x", None, SKIN, f"m{i}", 10_000, 1)
        for i, w in enumerate(words)
    ]
    scored = [s for c in items if (s := score_candidate(profile, c)) is not None]
    assert len(select_diverse(profile, scored)) == len(words)


# --- tekrar, cesitlilik ve kategorisiz urun ------------------------------------------


def _picked(slug: str, rows: list[tuple[str, str | None, str | None]], used=None) -> list[int]:
    profile = BY_SLUG[slug]
    items = [
        Candidate(i, title, brand, path, f"m{i}", 10_000, 1)
        for i, (title, brand, path) in enumerate(rows, start=1)
    ]
    scored = [s for c in items if (s := score_candidate(profile, c)) is not None]
    return [s.candidate.product_id for s in select_diverse(profile, scored, used)]


def test_same_listing_from_separate_catalog_records_is_shown_once():
    title = "Luce Altı Kişilik Kahve Fincan Takımı 80 ml"
    rows = [(f"Hype Store {title}", "Hype Store", None), (title, None, None), (title, None, None)]
    assert len(_picked("kahve-kosesi-kuruyoruz", rows)) == 1


def test_two_named_brands_are_not_treated_as_the_same_listing():
    rows = [
        ("Acme Altı Kişilik Kahve Fincan Takımı", "Acme", None),
        ("Zeta Altı Kişilik Kahve Fincan Takımı", "Zeta", None),
    ]
    assert len(_picked("kahve-kosesi-kuruyoruz", rows)) == 2


def test_unbranded_shade_variants_are_limited():
    shades = ["Soft Kiss", "Warming", "Ice Mocha", "Dark Cherry", "Hot Rust"]
    rows = [(f"Beaulis Mat Ruj {name}", None, MAKEUP) for name in shades]
    assert len(_picked("5-dakikada-hazir", rows)) == 2


def test_repeated_product_moves_back_but_is_not_banned():
    rows = [
        ("Seramidli Nemlendirici Krem Ala", None, SKIN),
        ("Hyaluronik Nemlendirici Serum Bere", None, SKIN),
    ]
    first = _picked("kuru-ciltlere-son", rows)
    again = _picked("kuru-ciltlere-son", rows, used={first[0]: 2})
    assert again == list(reversed(first))


def test_type_limit_is_flexible_when_nothing_else_fits():
    from dataclasses import replace

    profile = replace(
        Profile("t", slots=(Slot(("fincan",), ("ev-yasam",)),)),
        limits=((("fincan",), 2),),
        floor=3,
    )
    words = ["ala", "bere", "cilek", "dere", "elma"]
    items = [
        Candidate(i, f"Fincan {w} {w}x", None, "ev-yasam", f"m{i}", 1, 1)
        for i, w in enumerate(words)
    ]
    scored = [s for c in items if (s := score_candidate(profile, c)) is not None]
    assert len(select_diverse(profile, scored)) == 3


def test_single_type_collections_have_no_type_limit():
    for slug in ("kot-her-yerde", "bol-paca-sezonu", "kazak-mevsimi-basladi"):
        assert not BY_SLUG[slug].limits


def test_reserve_keeps_a_small_type_from_being_crowded_out_by_the_merchant_cap():
    from dataclasses import replace

    base = Profile(
        "t",
        boost=("celik",),
        slots=(Slot(("makinesi", "fincan"), ("ev-yasam",)),),
    )
    profile = replace(base, target=8, limits=((("makinesi",), 8), (("fincan",), 8)), reserve=2)
    words = ["ala", "bere", "cilek", "dere", "elma", "fidan"]
    items = [
        Candidate(i, f"Celik makinesi {w} {w}x", None, "ev-yasam", "m1", 1, 1)
        for i, w in enumerate(words)
    ]
    items += [
        Candidate(10, "Porselen fincan gul", None, "ev-yasam", "m1", 1, 1),
        Candidate(11, "Cam fincan lale", None, "ev-yasam", "m1", 1, 1),
    ]
    scored = [s for c in items if (s := score_candidate(profile, c)) is not None]
    picked = {s.candidate.product_id for s in select_diverse(profile, scored)}
    assert {10, 11} <= picked


def test_home_collection_is_not_made_of_chandeliers_only():
    rows = [
        (f"Rattan Avize {w} {w}x", None, "ev-yasam/aydinlatma")
        for w in ["ala", "bere", "cilek", "dere", "elma", "fidan", "gul"]
    ]
    rows += [
        ("Metal Lambader", None, "ev-yasam/aydinlatma"),
        ("Cam Vazo", None, "ev-yasam/dekorasyon"),
    ]
    picked = _picked("evi-daha-pahali-gosteren-seyler", rows)
    assert len([i for i in picked if i <= 7]) == 4
    assert {8, 9} <= set(picked)
