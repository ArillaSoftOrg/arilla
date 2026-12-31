"""Kaynak (platform) kayit defteri: bir platformu tanimlayan TEK yer (karar 0164).

Daha once kaynak bilgisi uc yere dagiliydi: kimlik kurali (`catalog_build/policy.py`),
besleme profili (`feeds/profiles.py`) ve para birimi/yenileme ayarlari. Burada tek kayitta
toplanir; `catalog_build.policy.POLICIES` buradan TUREtilir, kod degismez.

Yeni platform ekleme: `SourceDefinition` yaz, `register` et, adapter yaz (bkz.
`docs/platform-onboarding.md`). Ortak motora dokunulmaz.

`status`:
- `verified`: gercek ornekle dogrulanmis kimlik kurali; urun hattina girebilir.
- `sample`: yalnizca ornek veriyle yazilmis; gercek erisim/kimlik kurali DOGRULANMADI.
  Kapi/yayin hattina GIRMEZ (`catalog_policies` bunlari dondurmez).
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from typing import Literal

from platforms.constraints import (
    RetentionPolicy,
    SourceConstraints,
    UpdateLimits,
    UsageRights,
)
from platforms.contract import OfferKeyScheme, SourceKind

SourceStatus = Literal["verified", "sample"]
MerchantSourceType = Literal["xml_feed", "api", "affiliate_network", "user_discovered", "shopify"]

_SLUG = re.compile(r"^[a-z0-9][a-z0-9_-]{1,39}$")

#: Hepsiburada urun adresi: `/<slug>-p-<KOD>` (varyant) ya da `/<slug>-pm-<KOD>` (model).
#: Iki tur AYRI kimliktir; aralarindaki iliski dogrulanmadi (karar 0130).
HEPSIBURADA_URL = re.compile(
    r"^https://www\.hepsiburada\.com/[^/?#\s]+-(?:p|pm)-([A-Za-z0-9]{3,60})$"
)
_HEPSIBURADA_KIND = re.compile(r"-(p|pm)-[A-Za-z0-9]{3,60}$")


def hepsiburada_code_kind(url: str) -> str | None:
    """`p` (varyant adresi) / `pm` (model adresi); urun adresi degilse None."""
    match = _HEPSIBURADA_KIND.search(url)
    return match.group(1) if match else None


@dataclass(frozen=True)
class IdentityRule:
    """Kaynak ilan kimligi kurali (`offer.external_id` ve kanonik `offer.url`)."""

    id_pattern: re.Pattern[str]
    #: ILK grup kaynak kimligidir ve `external_id` ile AYNI olmali.
    url_pattern: re.Pattern[str]
    #: Fiyatsiz kesif defteri kaynagi (`catalog_discovery.source`, karar 0130).
    discovery_source: str | None = None
    #: Adresten kimlik TURU (or. Hepsiburada `p`/`pm`).
    url_kind: Callable[[str], str | None] | None = None
    #: Karar 0220: ilanin barkodu (GTIN) hangi adres turlerinde TEK bir ticari varyanti
    #: tanimlar. Yalniz bu turlerdeki urune `product.gtin` yazilir (`catalog_build identity`).
    #: Bos = kaynak ilani varyant duzeyinde degil; barkod urune yazilmaz (0111: GTIN varyanttir).
    gtin_url_kinds: frozenset[str] = frozenset()


@dataclass(frozen=True)
class MerchantInfo:
    """`merchant` satirinin kaynaktan gelen alanlari."""

    name: str
    domain: str
    source_type: MerchantSourceType
    affiliate_network: str | None = None
    affiliate_status: Literal["none", "pending", "active", "suspended"] = "none"
    deeplink_template: str | None = None


@dataclass(frozen=True)
class SourceDefinition:
    slug: str
    kind: SourceKind
    merchant: MerchantInfo
    constraints: SourceConstraints
    status: SourceStatus = "sample"
    offer_key_scheme: OfferKeyScheme = "listing"
    identity: IdentityRule | None = None
    #: Kaynagin ONAYLI para birimi; yoksa kosu para birimi uydurmaz (karar 0029).
    currency: str | None = None
    #: True: urun YALNIZCA kaynak ilani hattindan acilir (taslak -> kapi -> yayin) ve
    #: puanli cozumleyici bu magazanin tekliflerinden urun acmaz (karar 0130).
    listing_only: bool = False
    #: Kategori sistemi: `external_category_reference.source` degeri (varsa).
    category_system: str | None = None
    #: Pazar yeri mi (birden cok satici) — `seller` kaydi beklenir.
    is_marketplace: bool = False
    #: Ortak `source_parent_map.tsv` (kaynak kategori yolu -> ust kategori) bu kaynagin
    #: `offer.category_raw` yollariyla uretildi mi. Yalniz AliExpress icin dogrulandi; olmayan
    #: kaynakta otomatik hatta `parents` adimi ATLANIR (baska kaynagin yolu yanlis eslesmesin).
    source_parent_map: bool = False
    notes: str = ""

    def __post_init__(self) -> None:
        if not _SLUG.match(self.slug):
            raise ValueError(f"slug gecersiz: {self.slug!r}")
        if self.listing_only and self.identity is None:
            raise ValueError("listing_only kaynak icin identity kurali gerekir")
        if self.status == "verified" and self.identity is None:
            raise ValueError("verified kaynak identity kuralsiz olamaz")
        if self.currency is not None and not re.match(r"^[A-Z]{3}$", self.currency):
            raise ValueError("currency ISO-4217 olmali")
        if self.is_marketplace and self.offer_key_scheme == "listing":
            # Pazar yerinde ayni ilani birden cok satici satar: anahtar saticiyi tasimali.
            raise ValueError("pazar yeri kaynagi listing_seller anahtar semasi ister")


_REGISTRY: dict[str, SourceDefinition] = {}


def register(definition: SourceDefinition) -> SourceDefinition:
    if definition.slug in _REGISTRY:
        raise ValueError(f"kaynak zaten kayitli: {definition.slug}")
    _REGISTRY[definition.slug] = definition
    return definition


def get(slug: str) -> SourceDefinition | None:
    return _REGISTRY.get(slug)


def all_definitions() -> dict[str, SourceDefinition]:
    return dict(_REGISTRY)


def foreign_currency(slug: str) -> str | None:
    """Kaynagin onayli TRY disi para birimi (yaklasik TRY icin kur gerekir); yoksa None."""
    definition = _REGISTRY.get(slug)
    if definition is None or definition.currency in (None, "TRY"):
        return None
    return definition.currency


def catalog_definitions() -> dict[str, SourceDefinition]:
    """Kapi/yayin hattina girebilen (dogrulanmis kimlik kurali olan) kaynaklar."""
    return {
        slug: d
        for slug, d in _REGISTRY.items()
        if d.status == "verified" and d.identity is not None
    }


def listing_only_slugs() -> frozenset[str]:
    """Cozumleyicinin urun ACMADIGI magazalar. Durumdan BAGIMSIZ (fail-closed): dogrulanmamis
    (`sample`) bir `listing_only` kaynak da puanli cozumleyiciye girmez (karar 0221)."""
    return frozenset(s for s, d in _REGISTRY.items() if d.listing_only)


def onboarding_problems(definition: SourceDefinition) -> list[str]:
    """Yeni kaynak kaydi icin otomatik kontrol listesi. Bos liste = hazir."""
    problems: list[str] = []
    rights = definition.constraints.rights
    if rights.data_license == "unknown":
        problems.append("data_license_unknown")
    if definition.status == "verified":
        if definition.identity is None:
            problems.append("identity_missing")
        if definition.currency is None:
            problems.append("currency_unverified")
    if definition.is_marketplace and definition.offer_key_scheme != "listing_seller":
        problems.append("marketplace_needs_listing_seller_key")
    if rights.may_display_prices and not rights.may_store_prices:
        problems.append("display_without_store")
    return problems


# --------------------------------------------------------------------------
# Kayitlar. AliExpress ve Hepsiburada degerleri mevcut koddan TASINDI (davranis ayni).
# --------------------------------------------------------------------------

# Admitad:6115 profili (karar 0112): offer@id = 16 haneli urun kimligi; besleme gunde iki
# kez kosar, fiyat 2 gunden eskiyse yayina alinmaz (karar 0160). Fiyat USD.
ALIEXPRESS = register(
    SourceDefinition(
        slug="aliexpress",
        kind="feed",
        status="verified",
        listing_only=True,
        source_parent_map=True,
        currency="USD",
        merchant=MerchantInfo(
            name="AliExpress",
            domain="aliexpress.com",
            source_type="affiliate_network",
            affiliate_network="admitad",
            affiliate_status="active",
            deeplink_template="{affiliate_url}&subid={click_id}",
        ),
        identity=IdentityRule(
            id_pattern=re.compile(r"^[0-9]{10,20}$"),
            url_pattern=re.compile(
                r"^https://(?:www\.|[a-z]{2}\.)?aliexpress\.com/item/([0-9]{10,20})\.html$"
            ),
        ),
        constraints=SourceConstraints(
            rights=UsageRights(
                data_license="affiliate_terms",
                may_store_prices=True,
                may_display_prices=True,
                may_hotlink_images=True,
                may_mirror_images=False,
                may_track_clicks=True,
                foreign_currency_display=True,
            ),
            retention=RetentionPolicy(price_history_days=None),
            update=UpdateLimits(
                min_refresh_interval=timedelta(hours=11),
                max_price_age=timedelta(days=2),
                requests_per_minute=10,
                max_concurrency=2,
                batch_size=5_000,
            ),
        ),
        notes="Admitad:6115 YML; GTIN/marka/varyant yok, ilan = urun (karar 0112).",
    )
)

# Yonetici toplamasi (karar 0115/0117/0130). Kota: gunde 20k / ayda 60k istek (karar 0126).
HEPSIBURADA = register(
    SourceDefinition(
        slug="hepsiburada",
        kind="json",
        status="verified",
        listing_only=True,
        currency="TRY",
        category_system="hepsiburada",
        is_marketplace=False,
        merchant=MerchantInfo(
            name="Hepsiburada",
            domain="hepsiburada.com",
            source_type="user_discovered",
        ),
        identity=IdentityRule(
            id_pattern=re.compile(r"^[A-Za-z0-9]{3,60}$"),
            url_pattern=HEPSIBURADA_URL,
            discovery_source="hepsiburada",
            url_kind=hepsiburada_code_kind,
            # `-p-` tek varyant, `-pm-` model/grup (0130): barkod yalniz `-p-` urununu tanimlar.
            gtin_url_kinds=frozenset({"p"}),
        ),
        constraints=SourceConstraints(
            rights=UsageRights(
                data_license="operator_collected",
                may_store_prices=True,
                may_display_prices=True,
                may_hotlink_images=True,
                may_track_clicks=True,
            ),
            # Karar 0220: fiyat tazeligi haftalik yenileme + 1 gun pay; 2 gun her HB urununu
            # kapida bayat yapiyordu. Kosu sikligi kaynak politikasindadir (collection_source,
            # 0119: haftada 100 / ayda 400, kullanici beyani 26 Kasim 2026); burasi bilgi amaclidir.
            update=UpdateLimits(
                min_refresh_interval=timedelta(hours=1),
                max_price_age=timedelta(days=8),
                requests_per_minute=20,
                daily_request_budget=20_000,
                max_concurrency=1,
                batch_size=500,
            ),
        ),
        notes="Yonetici tarayicisi toplamasi; resmi API/besleme yok (karar 0115).",
    )
)

#: Trendyol kanonik urun adresi: `/<marka>/<slug>-p-<contentId>` (karar 0118 §5). Toplama
#: tarafinin (`packages/core` `trendyolCanonical`) kabul ettigi bicimle AYNI; sorgu/parca yok.
TRENDYOL_URL = re.compile(r"^https://www\.trendyol\.com/[^/?#\s]+/[^/?#\s]+-p-([0-9]{1,20})$")

# Yonetici tarayicisi toplamasi (karar 0118, 0221). Kimlik kurali kayitli GERCEK orneklerle
# dogrulandi (`packages/core/src/catalog-collection/fixtures`: urun sayfasi `product.id` ==
# adresteki `-p-<contentId>`; test `test_trendyol_identity.py`).
# Teklif SATICI BASINA DEGIL URUN BASINADIR (0118 §5): `external_id` = contentId, kazanan satici
# degisince urun cogalmaz, `seller_id` guncellenir. Bu yuzden anahtar semasi `listing` ve
# (Hepsiburada gibi) `is_marketplace=False`: kayit defterindeki "pazar yeri" bayragi "ayni ilan
# icin birden cok satici teklifi toplanir" demektir; Trendyol'da yalniz kazanan satici okunur.
# `listing_only`: urun YALNIZCA taslak -> kapi -> yayin hattindan acilir; cozumleyici bu
# magazanin tekliflerinden urun acmaz (karar 0130). Toplama iki yerden KAPALIDIR
# (`collection_source.enabled=FALSE`, `TRENDYOL_COLLECTION_ENABLED`); bu kayit onu acmaz.
TRENDYOL = register(
    SourceDefinition(
        slug="trendyol",
        kind="json",
        status="verified",
        listing_only=True,
        currency="TRY",
        category_system="trendyol",
        is_marketplace=False,
        offer_key_scheme="listing",
        merchant=MerchantInfo(
            name="Trendyol",
            domain="trendyol.com",
            source_type="user_discovered",
        ),
        identity=IdentityRule(
            id_pattern=re.compile(r"^[0-9]{1,20}$"),
            url_pattern=TRENDYOL_URL,
        ),
        constraints=SourceConstraints(
            rights=UsageRights(
                data_license="operator_collected",
                may_store_prices=True,
                may_display_prices=True,
                may_hotlink_images=True,
                may_track_clicks=True,
            ),
            update=UpdateLimits(
                # Kota sistem seviyesindedir (collection_source + 0070/0075/0119 tetikleyicisi).
                # Karar 0221: HB ile ayni tazelik; haftalik ya da daha sik toplama 2 gunluk (0160)
                # esikle kapida bayat sayilmaz.
                min_refresh_interval=timedelta(hours=1),
                max_price_age=timedelta(days=8),
                requests_per_minute=3,
                max_concurrency=1,
                batch_size=500,
            ),
        ),
        notes="Yonetici tarayicisi toplamasi; resmi API/CORS yok, ek ag istegi yok (karar 0118).",
    )
)

#: n11 kanonik urun adresi (karar 0240); `packages/core` `n11Canonical` ile ayni.
N11_URL = re.compile(r"^https://www\.n11\.com/urun/[^/?#\s]+-([0-9]{1,20})$")

# Karar 0240: Trendyol ile ayni teklif modeli (urun basina, yalniz gorunen satici) ve ayni sinirlar.
N11 = register(
    SourceDefinition(
        slug="n11",
        kind="json",
        status="verified",
        listing_only=True,
        currency="TRY",
        category_system="n11",
        is_marketplace=False,
        offer_key_scheme="listing",
        merchant=MerchantInfo(
            name="n11",
            domain="n11.com",
            source_type="user_discovered",
        ),
        identity=IdentityRule(
            id_pattern=re.compile(r"^[0-9]{1,20}$"),
            url_pattern=N11_URL,
        ),
        constraints=SourceConstraints(
            rights=UsageRights(
                data_license="operator_collected",
                may_store_prices=True,
                may_display_prices=True,
                may_hotlink_images=True,
                may_track_clicks=True,
            ),
            update=UpdateLimits(
                # Kota sistem seviyesindedir (collection_source + 0070/0075/0119 tetikleyicisi).
                # Karar 0221: HB ile ayni tazelik; haftalik ya da daha sik toplama 2 gunluk (0160)
                # esikle kapida bayat sayilmaz.
                min_refresh_interval=timedelta(hours=1),
                max_price_age=timedelta(days=8),
                requests_per_minute=3,
                max_concurrency=1,
                batch_size=500,
            ),
        ),
        notes="Yonetici tarayicisi toplamasi; ek ag istegi yok (karar 0240).",
    )
)

#: PttAVM kanonik urun adresi (karar 0241); `packages/core` `pttavmCanonical` ile ayni.
PTTAVM_URL = re.compile(r"^https://www\.pttavm\.com/[a-z0-9-]+-p-([0-9]{1,20})$")

# Karar 0241: Trendyol ile ayni teklif modeli.
PTTAVM = register(
    SourceDefinition(
        slug="pttavm",
        kind="json",
        status="verified",
        listing_only=True,
        currency="TRY",
        category_system="pttavm",
        is_marketplace=False,
        offer_key_scheme="listing",
        merchant=MerchantInfo(
            name="PttAVM",
            domain="pttavm.com",
            source_type="user_discovered",
        ),
        identity=IdentityRule(
            id_pattern=re.compile(r"^[0-9]{1,20}$"),
            url_pattern=PTTAVM_URL,
        ),
        constraints=SourceConstraints(
            rights=UsageRights(
                data_license="operator_collected",
                may_store_prices=True,
                may_display_prices=True,
                may_hotlink_images=True,
                may_track_clicks=True,
            ),
            update=UpdateLimits(
                # Kota sistem seviyesindedir (collection_source + 0070/0075/0119 tetikleyicisi).
                # Karar 0221: HB ile ayni tazelik; haftalik ya da daha sik toplama 2 gunluk (0160)
                # esikle kapida bayat sayilmaz.
                min_refresh_interval=timedelta(hours=1),
                max_price_age=timedelta(days=8),
                requests_per_minute=3,
                max_concurrency=1,
                batch_size=500,
            ),
        ),
        notes="Yonetici tarayicisi toplamasi; ek ag istegi yok (karar 0241).",
    )
)

#: Pazarama kanonik urun adresi (karar 0242); `packages/core` `pazaramaCanonical` ile ayni.
PAZARAMA_URL = re.compile(r"^https://www\.pazarama\.com/[a-z0-9-]+-p-([A-Za-z0-9_-]{2,100})$")

# Karar 0242: Trendyol ile ayni teklif modeli.
PAZARAMA = register(
    SourceDefinition(
        slug="pazarama",
        kind="json",
        status="verified",
        listing_only=True,
        currency="TRY",
        category_system="pazarama",
        is_marketplace=False,
        offer_key_scheme="listing",
        merchant=MerchantInfo(
            name="Pazarama",
            domain="pazarama.com",
            source_type="user_discovered",
        ),
        identity=IdentityRule(
            id_pattern=re.compile(r"^[A-Za-z0-9_-]{2,100}$"),
            url_pattern=PAZARAMA_URL,
        ),
        constraints=SourceConstraints(
            rights=UsageRights(
                data_license="operator_collected",
                may_store_prices=True,
                may_display_prices=True,
                may_hotlink_images=True,
                may_track_clicks=True,
            ),
            update=UpdateLimits(
                # Kota sistem seviyesindedir (collection_source + 0070/0075/0119 tetikleyicisi).
                # Karar 0221: HB ile ayni tazelik; haftalik ya da daha sik toplama 2 gunluk (0160)
                # esikle kapida bayat sayilmaz.
                min_refresh_interval=timedelta(hours=1),
                max_price_age=timedelta(days=8),
                requests_per_minute=3,
                max_concurrency=1,
                batch_size=500,
            ),
        ),
        notes="Yonetici tarayicisi toplamasi; ek ag istegi yok (karar 0242).",
    )
)

#: Gratis kanonik urun adresi (karar 0249).
GRATIS_URL = re.compile(r"^https://www\.gratis\.com/(?:[a-z0-9-]+/)?[a-z0-9-]+-p-([0-9]{1,20})$")

# Karar 0249: Trendyol ile ayni teklif modeli.
GRATIS = register(
    SourceDefinition(
        slug="gratis",
        kind="json",
        status="verified",
        listing_only=True,
        currency="TRY",
        category_system="gratis",
        is_marketplace=False,
        offer_key_scheme="listing",
        merchant=MerchantInfo(
            name="Gratis",
            domain="gratis.com",
            source_type="user_discovered",
        ),
        identity=IdentityRule(
            id_pattern=re.compile(r"^[0-9]{1,20}$"),
            url_pattern=GRATIS_URL,
        ),
        constraints=SourceConstraints(
            rights=UsageRights(
                data_license="operator_collected",
                may_store_prices=True,
                may_display_prices=True,
                may_hotlink_images=True,
                may_track_clicks=True,
            ),
            update=UpdateLimits(
                # Kota sistem seviyesindedir (collection_source + 0070/0075/0119 tetikleyicisi).
                # Karar 0221: HB ile ayni tazelik; haftalik ya da daha sik toplama 2 gunluk (0160)
                # esikle kapida bayat sayilmaz.
                min_refresh_interval=timedelta(hours=1),
                max_price_age=timedelta(days=8),
                requests_per_minute=3,
                max_concurrency=1,
                batch_size=500,
            ),
        ),
        notes="Yonetici tarayicisi toplamasi; ek ag istegi yok (karar 0249).",
    )
)

#: Rossmann kanonik urun adresi (karar 0249).
ROSSMANN_URL = re.compile(r"^https://www\.rossmann\.com\.tr/[a-z0-9-]+-p-([a-z0-9]{4,30})$")

# Karar 0249: Trendyol ile ayni teklif modeli.
ROSSMANN = register(
    SourceDefinition(
        slug="rossmann",
        kind="json",
        status="verified",
        listing_only=True,
        currency="TRY",
        category_system="rossmann",
        is_marketplace=False,
        offer_key_scheme="listing",
        merchant=MerchantInfo(
            name="Rossmann",
            domain="rossmann.com.tr",
            source_type="user_discovered",
        ),
        identity=IdentityRule(
            id_pattern=re.compile(r"^[a-z0-9]{4,30}$"),
            url_pattern=ROSSMANN_URL,
        ),
        constraints=SourceConstraints(
            rights=UsageRights(
                data_license="operator_collected",
                may_store_prices=True,
                may_display_prices=True,
                may_hotlink_images=True,
                may_track_clicks=True,
            ),
            update=UpdateLimits(
                # Kota sistem seviyesindedir (collection_source + 0070/0075/0119 tetikleyicisi).
                # Karar 0221: HB ile ayni tazelik; haftalik ya da daha sik toplama 2 gunluk (0160)
                # esikle kapida bayat sayilmaz.
                min_refresh_interval=timedelta(hours=1),
                max_price_age=timedelta(days=8),
                requests_per_minute=3,
                max_concurrency=1,
                batch_size=500,
            ),
        ),
        notes="Yonetici tarayicisi toplamasi; ek ag istegi yok (karar 0249).",
    )
)


def _direct_store(slug: str, name: str, domain: str, url_pattern: str, id_pattern: str) -> None:
    """Magazanin kendi sitesinden sunucu toplayicisiyla okunan kaynak (karar 0389)."""
    register(
        SourceDefinition(
            slug=slug,
            kind="json",
            status="verified",
            listing_only=True,
            currency="TRY",
            category_system=slug,
            merchant=MerchantInfo(name=name, domain=domain, source_type="user_discovered"),
            identity=IdentityRule(
                id_pattern=re.compile(id_pattern), url_pattern=re.compile(url_pattern)
            ),
            constraints=SourceConstraints(
                rights=UsageRights(
                    data_license="operator_collected",
                    may_store_prices=True,
                    may_display_prices=True,
                    may_hotlink_images=True,
                    may_track_clicks=True,
                ),
                update=UpdateLimits(
                    min_refresh_interval=timedelta(hours=24),
                    max_price_age=timedelta(days=8),
                    requests_per_minute=15,
                    max_concurrency=1,
                    batch_size=500,
                ),
            ),
            notes="Sunucu toplayicisi; magaza izni yok, sartlarda yasak bulunmadi (karar 0389).",
        )
    )


_direct_store(
    "koton",
    "Koton",
    "koton.com",
    r"^https://www\.koton\.com/[a-z0-9-]+-([0-9]{6,9}(?:-[0-9]{1,3})?)/$",
    r"^[0-9]{6,9}(-[0-9]{1,3})?$",
)
_direct_store(
    "beymen",
    "Beymen",
    "beymen.com",
    r"^https://www\.beymen\.com/tr/p_[^/?#\s]+_([0-9]{4,12})$",
    r"^[0-9]{4,12}$",
)
_direct_store(
    "dermoeczanem",
    "Dermoeczanem",
    "dermoeczanem.com",
    r"^https://www\.dermoeczanem\.com/([a-z0-9-]{3,200})$",
    r"^[a-z0-9-]{3,200}$",
)
_direct_store(
    "damattween",
    "D'S Damat",
    "damattween.com",
    r"^https://www\.damattween\.com/[a-z0-9-]+-([0-9]{13})/$",
    r"^[0-9]{13}$",
)
_direct_store(
    "king",
    "King",
    "king.com.tr",
    r"^https://www\.king\.com\.tr/products/([A-Za-z0-9%._-]{3,200})$",
    r"^[A-Za-z0-9%._-]{3,200}$",
)
_direct_store(
    "fakir",
    "Fakir",
    "fakir.com.tr",
    r"^https://www\.fakir\.com\.tr/([a-z0-9-]{3,200})$",
    r"^[a-z0-9-]{3,200}$",
)

#: Canli gorunum (kayit sirasinda guncellenir): `registry.ALL[slug]`.
ALL = _REGISTRY

__all__ = [
    "ALL",
    "foreign_currency",
    "ALIEXPRESS",
    "HEPSIBURADA",
    "TRENDYOL",
    "HEPSIBURADA_URL",
    "TRENDYOL_URL",
    "IdentityRule",
    "MerchantInfo",
    "SourceDefinition",
    "all_definitions",
    "catalog_definitions",
    "get",
    "hepsiburada_code_kind",
    "listing_only_slugs",
    "onboarding_problems",
    "register",
]
