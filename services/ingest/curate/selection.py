"""Aday puanlama ve cesitlilikli secim (saf fonksiyonlar, karar 0077).

Ayni girdi her zaman ayni siralamayi verir (rastgelelik yok). Komisyon orani
HICBIR yerde sinyal degildir (CLAUDE.md: komisyon siralamayi belirlemez).
"""

from __future__ import annotations

import math
import re
from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass, field
from functools import lru_cache

from classify.decide import ProductFacts, decide
from curate.text import (
    blocks,
    count_matches,
    family_signature,
    fold,
    jaccard,
    same_family,
    signature,
)

#: Bir trendde gosterilecek en cok urun / altinda "az" sayilan sinir.
TARGET_PRODUCTS = 24
LOW_MATCH_THRESHOLD = 12
#: `packages/core` `MIN_PUBLIC_TREND_PRODUCTS` ile AYNI (testle sabitlenir).
MIN_PUBLIC_PRODUCTS = 4

MAX_PER_BRAND = 3
#: Feed'lerde "marka yok" yerine yazilan degerler: marka sayilmaz.
PLACEHOLDER_BRANDS = frozenset({"diger", "other", "-", "markasiz", "unbranded"})
#: Tek magazanin / tek alt kategorinin hedefteki payi.
MAX_MERCHANT_SHARE = 0.5
MAX_CATEGORY_SHARE = 0.5
#: Bu benzerlikten sonrasi ayni urunun varyanti sayilir ve elenir.
NEAR_DUPLICATE_JACCARD = 0.75

CORE_WEIGHT = 3.0
CORE_CAP = 2
BOOST_WEIGHT = 1.0
BOOST_CAP = 3
MULTI_OFFER_BONUS = 0.5
#: Baska koleksiyonda secilmis urun, her secim icin bu kadar puan geriden siralanir.
REPEAT_PENALTY = 1.0
MAX_REPEAT_STEPS = 2
#: Kategorisiz baslikta bunlardan biri varsa urun alinmaz (evcil hayvan, oyuncak, bebek).
UNCATEGORIZED_BLOCK = (
    "kedi", "kopek", "kus", "evcil", "oyuncak", "bebek", "baby", "yenidogan", "cocuk", "futbol",
    "kamerali",
)  # fmt: skip
#: Ayni markanin ayni turde en cok bu kadar tonu yan yana gosterilir.
SHADE_TYPES = ("ruj", "lipstick", "fondoten", "kapatici", "allik")
MAX_SHADES = 2
_NEGATED = re.compile(r"gozenek(?:leri|ler)? tikama[a-z]*")


@dataclass(frozen=True)
class Slot:
    """Koleksiyona uygun bir urun turu: BASLIKTAKI tur ifadesi VE alt kategori birlikte.

    `types`: tur ifadeleri (marka metnine bakilmaz). `categories`: izinli yollar; urun bir
    atada siniflanmissa (kaba siniflama, or. "moda") da kabul edilir. `uncategorized`:
    kategorisiz urun yalniz tur ifadesiyle kabul edilir (yalniz belirsiz olmayan ifadeler).
    `not_types`: biri varsa bu tur DEGILDIR.
    """

    types: tuple[str, ...]
    categories: tuple[str, ...]
    uncategorized: bool = False
    not_types: tuple[str, ...] = ()
    #: Kategorisiz urunu tek basina kabul ettirecek kadar belirsiz olmayan ifadeler.
    strong: tuple[str, ...] = ()


@dataclass(frozen=True)
class Profile:
    """Bir trendin anlamsal secim profili.

    `slots` tanimliysa urun bir `Slot`a uymak ZORUNDADIR; `core` (varsa) ayrica aranan TEMA
    sinyalidir (renk, malzeme, ihtiyac) ve tek basina urunu kabul ettirmez. `slots` yoksa
    `core` tek basina calisir (yalniz testler; yayindaki profillerin hepsi `slots`ludur).
    `core`: en az biri ZORUNLU (yoksa urun aday degildir).
    `boost`: ek sinyal. `exclude`: biri varsa urun elenir.
    `categories`: izinli `category.path` onekleri (bos = hepsi).
    `price_max`: kurus; urun `min_price`i bunu asamaz.
    `min_boost`: en az bu kadar boost terimi eslesmeli.
    `min_score`: puan tabani. `note`: bos profillerin gerekcesi.
    """

    slug: str
    core: tuple[str, ...] = ()
    boost: tuple[str, ...] = ()
    exclude: tuple[str, ...] = ()
    categories: tuple[str, ...] = ()
    price_max: int | None = None
    min_boost: int = 0
    min_score: float = 0.0
    target: int = TARGET_PRODUCTS
    note: str = ""
    slots: tuple[Slot, ...] = ()
    #: Tek alt kategorinin liste payi. Tanimi geregi tek turden olusan koleksiyonlarda 1.0.
    category_share: float = MAX_CATEGORY_SHARE
    #: Tur basina esnek ust sinir: (baslik ifadeleri, en cok). Urun ilk uyan gruba sayilir.
    limits: tuple[tuple[tuple[str, ...], int], ...] = ()
    #: Sinirlar listeyi bu sayinin altina indirirse, sinir asan UYGUN urunlerle tamamlanir.
    floor: int = 8
    #: Her tur grubundan ONCE bu kadar urun ayrilir: kalabalik bir tur magaza kotasini
    #: tek basina tuketip digerlerini disarida birakmasin.
    reserve: int = 0


@dataclass(frozen=True)
class Candidate:
    product_id: int
    title: str
    brand: str | None
    category_path: str | None
    merchant: str
    min_price: int
    offer_count: int


@dataclass
class Scored:
    candidate: Candidate
    score: float
    sig: frozenset[str] = field(default_factory=frozenset)
    family: frozenset[str] = field(default_factory=frozenset)


def category_allowed(profile: Profile, path: str | None) -> bool:
    if not profile.categories:
        return True
    if not path:
        return False
    return any(path == c or path.startswith(c + "/") for c in profile.categories)


def slot_allows_category(slot: Slot, path: str | None) -> bool:
    if not path:
        return slot.uncategorized or bool(slot.strong)
    return any(
        path == c or path.startswith(c + "/") or c.startswith(path + "/") for c in slot.categories
    )


@lru_cache(maxsize=65536)
def title_category(title: str) -> tuple[str | None, bool]:
    """Merkezi siniflandiricinin (karar 0133) yalniz basliktan karari: (yol, belirsiz_mi).

    Saf ve modelsizdir; veritabanina yazmaz. `belirsiz`: celisen kanit ya da parca/uyumluluk
    basligi - kategorisiz urun bu durumda alinmaz.
    """
    decision = decide(ProductFacts(title, True, None, None, None, None))
    if decision.state == "applied":
        return decision.category_path, False
    return None, decision.category_basis == "conflict" or decision.detail == "part_title"


def _uncategorized_fits(slot: Slot, title: str, folded: str) -> bool:
    if count_matches(UNCATEGORIZED_BLOCK, folded.replace("kedi gozu", "")):
        return False
    # Siniflandirici yalniz VETO eder: basliktan olumlu karari tek basina kabul sayilmaz
    # (olcumde futbol topunu ev tekstili sayabiliyor). Kabul icin kesin tur ifadesi gerekir.
    path, ambiguous = title_category(title)
    if ambiguous or (path is not None and not slot_allows_category(slot, path)):
        return False
    return slot.uncategorized or count_matches(slot.strong, folded) > 0


def matching_slot(profile: Profile, title: str, path: str | None) -> Slot | None:
    folded = fold(title)
    for slot in profile.slots:
        if not count_matches(slot.types, folded) or count_matches(slot.not_types, folded):
            continue
        if slot_allows_category(slot, path) if path else _uncategorized_fits(slot, title, folded):
            return slot
    return None


def score_candidate(profile: Profile, candidate: Candidate) -> Scored | None:
    """Aday degilse `None`; degilse puanli sonuc."""
    if not profile.core and not profile.slots:
        return None
    # Kategorisiz urun kok kategori kapisindan degil, tur kapisindan (`matching_slot`) gecer.
    uncategorized = bool(profile.slots) and not candidate.category_path
    if not uncategorized and not category_allowed(profile, candidate.category_path):
        return None
    if profile.price_max is not None and candidate.min_price > profile.price_max:
        return None

    text = fold(candidate.title + " " + (candidate.brand or ""))
    if profile.exclude and any(blocks(term, text) for term in profile.exclude):
        return None

    type_hits = 0
    if profile.slots:
        if matching_slot(profile, candidate.title, candidate.category_path) is None:
            return None
        type_hits = 1
    text = _NEGATED.sub(" ", text)  # "gozenekleri tikamayan" gozenek urunu degildir
    core_hits = count_matches(profile.core, text)
    if profile.core and core_hits == 0:
        return None
    boost_hits = count_matches(profile.boost, text)
    if boost_hits < profile.min_boost:
        return None

    score = (
        CORE_WEIGHT * min(type_hits + core_hits, CORE_CAP)
        + BOOST_WEIGHT * min(boost_hits, BOOST_CAP)
        + (MULTI_OFFER_BONUS if candidate.offer_count > 1 else 0.0)
    )
    if score < profile.min_score:
        return None
    return Scored(candidate, score, signature(candidate.title), family_signature(candidate.title))


def _type_group(profile: Profile, title: str) -> tuple[int, int] | None:
    folded = fold(title)
    for index, (terms, limit) in enumerate(profile.limits):
        if count_matches(terms, folded):
            return index, limit
    return None


def _brand_key(brand: str | None) -> str | None:
    key = fold(brand) if brand else None
    return None if not key or key in PLACEHOLDER_BRANDS else key


def same_listing(a: Scored, b: Scored) -> bool:
    """Ayni urunun ayri katalog kaydi mi: basliga yazilmis marka/satici adi atilinca
    kalan kelimeler birebir ayni. Iki FARKLI dolu marka yalniz biri digerinin basliginda
    yoksa da ayri urundur; bu yuzden markalardan biri bos olmali ya da ikisi esit olmali.
    Yalniz koleksiyon secimi icindir, katalog kayitlarini birlestirmez."""
    x, y = _brand_key(a.candidate.brand), _brand_key(b.candidate.brand)
    if x and y and x != y:
        return False
    drop = signature(x or "") | signature(y or "")
    left, right = a.family - drop, b.family - drop
    return same_family(left, right)


def _shade_line(candidate: Candidate) -> tuple[str, str] | None:
    """Ton secenekli makyajda (marka, tur). Marka bos ise basligin ilk kelimesi."""
    folded = fold(candidate.title)
    for term in SHADE_TYPES:
        if count_matches((term,), folded):
            return _brand_key(candidate.brand) or folded.split(" ", 1)[0], term
    return None


def select_diverse(
    profile: Profile, scored: list[Scored], used: Mapping[int, int] | None = None
) -> list[Scored]:
    """Puana gore sirali, cesitlilik kisitli secim.

    Kisitlar: marka basina en cok `MAX_PER_BRAND`, magaza ve alt kategori basina hedefin
    `MAX_*_SHARE` payi, yakin-kopya (varyant) elenir. Bunlar doldurmak icin GEVSETILMEZ.
    Tur siniri (`Profile.limits`) esnektir: liste `floor` altinda kalirsa sinir asan ama
    uygun urunlerle `floor`a tamamlanir. `used`: urunun onceki koleksiyonlarda kac kez
    secildigi; yasak degil, yalniz siralamada geriye iter.
    """
    target = profile.target
    merchant_cap = max(4, math.ceil(target * MAX_MERCHANT_SHARE))
    category_cap = max(4, math.ceil(target * profile.category_share))
    used = used or {}

    def rank(s: Scored) -> tuple[float, int, int]:
        penalty = REPEAT_PENALTY * min(used.get(s.candidate.product_id, 0), MAX_REPEAT_STEPS)
        return (-(s.score - penalty), -s.candidate.offer_count, s.candidate.product_id)

    brands: Counter[str] = Counter()
    merchants: Counter[str] = Counter()
    categories: Counter[str] = Counter()
    types: Counter[int] = Counter()
    shades: Counter[tuple[str, str]] = Counter()
    picked: list[Scored] = []

    def take(item: Scored, *, limited: bool) -> bool:
        c = item.candidate
        brand_key = _brand_key(c.brand)
        if brand_key and brands[brand_key] >= MAX_PER_BRAND:
            return True
        if merchants[c.merchant] >= merchant_cap:
            return True
        # Yalniz ALT kategori ("moda/ayakkabi") cesitlilik sayilir; tek parca kok
        # kategori ("ev-yasam") tum urunleri kapsar, sinir koymak anlamsiz olur.
        cat_key = c.category_path if c.category_path and "/" in c.category_path else None
        if cat_key and categories[cat_key] >= category_cap:
            return True
        if any(
            jaccard(item.sig, other.sig) >= NEAR_DUPLICATE_JACCARD
            or same_family(item.family, other.family)
            or same_listing(item, other)
            for other in picked
        ):
            return True
        line = _shade_line(c)
        if line and shades[line] >= MAX_SHADES:
            return True
        group = _type_group(profile, c.title)
        if limited and group and types[group[0]] >= group[1]:
            return False  # yalniz tur siniri yuzunden bekliyor
        picked.append(item)
        if brand_key:
            brands[brand_key] += 1
        merchants[c.merchant] += 1
        if line:
            shades[line] += 1
        if cat_key:
            categories[cat_key] += 1
        if group:
            types[group[0]] += 1
        return True

    ordered = sorted(scored, key=rank)
    if profile.reserve:
        for index in range(len(profile.limits)):
            for item in ordered:
                if types[index] >= profile.reserve or len(picked) >= target:
                    break
                group = _type_group(profile, item.candidate.title)
                if group and group[0] == index and item not in picked:
                    take(item, limited=True)
    deferred: list[Scored] = []
    for item in (s for s in ordered if s not in picked):
        if len(picked) >= target:
            break
        if not take(item, limited=True):
            deferred.append(item)
    for item in deferred:
        if len(picked) >= min(profile.floor, target):
            break
        take(item, limited=False)
    return sorted(picked, key=rank)
