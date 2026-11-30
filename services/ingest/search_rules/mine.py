"""Kural adayi madenciligi (karar 0225): katalogdan tur basina aksesuar sozu ONERISI. Saf
istatistik.

Elle binlerce kelime girmek yerine her urun turunun basliklarinda, tur adindan hemen sonra (en
fazla bir
belirtec arayla) ya da on isaretten ("yedek", "replacement", "ersatz", "bos") sonra gelen soz
obekleri
sayilir. Aday puani iki bagimsiz isarete dayanir:

- uyumluluk orani: obegi tasiyan basliklarda uyumluluk isareti ("uyumlu", "icin", "compatible",
"for",
  "fur", "passend") orani; aksesuar basligi isareti tasir (kaldirac = oran / turun genel orani,
  bilgi);
- fiyat orani: obegi tasiyan basliklarin medyan fiyati / turun UST CEYREK fiyati; aksesuar ucuzdur.
  Medyan degil ust ceyrek: cogu turde basliklarin cogunlugu aksesuardir ("akilli saat" sonuclarinin
  buyuk kismi kordon/kilif), medyan aksesuar fiyatina kayar.

Model yok, ucretli cagri yok. Cikti yalniz ONERIDIR: yonetim panelinde insan kabul edene kadar arama
davranisi degismez. Var olan tur/sinif yuzeyleri ve sayi/renk/olcu gibi ozellik sozleri elenir.
"""

from __future__ import annotations

import math
import re
import statistics
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field

from search_rules.roles import rule_head

MINER_VERSION = 1

COMPAT = frozenset(
    {"uyumlu", "icin", "compatible", "for", "fits", "fit", "fur", "passend", "kompatibel"}
)
PRE = frozenset({"yedek", "replacement", "spare", "ersatz", "bos", "empty", "leer"})
#: Ozellik/dolgu sozleri: aksesuar degil (renk, olcu, malzeme, pazarlama).
STOP = frozenset(
    {
        "ve",
        "ile",
        "and",
        "the",
        "with",
        "mit",
        "und",
        "set",
        "seti",
        "adet",
        "pcs",
        "pc",
        "li",
        "new",
        "yeni",
        "orijinal",
        "original",
        "pro",
        "max",
        "mini",
        "plus",
        "ultra",
        "lite",
        "siyah",
        "beyaz",
        "kirmizi",
        "mavi",
        "yesil",
        "gri",
        "pembe",
        "black",
        "white",
        "red",
        "blue",
        "green",
        "grey",
        "gray",
        "pink",
        "schwarz",
        "weiss",
        "rot",
        "blau",
        "for",
        "icin",
        "kadin",
        "erkek",
        "women",
        "men",
        "unisex",
        "cocuk",
        "kids",
        "buyuk",
        "kucuk",
        "large",
        "small",
        "akilli",
        "smart",
        "kablosuz",
        "wireless",
        "bluetooth",
        "dijital",
        "digital",
        "portable",
        "tasinabilir",
        "hizli",
        "fast",
        "yuksek",
        "high",
        "dikey",
        "robot",
        "el",
        "hand",
        "handheld",
        "cordless",
        "kablolu",
        "sarjli",
        "akulu",
        "full",
        "hd",
        "inch",
        "cm",
        "mm",
        "ml",
        "gb",
        "tb",
        "mah",
        "w",
        "v",
        "watt",
        "volt",
        "edp",
        "edt",
        "eau",
        "de",
        "parfum",
        "kanepe",
        "uclu",
        "ikili",
        "tekli",
        "koltuk",
        "takimi",
        # Urun adinin devami ya da yer/kullanim sozu: aksesuar degil (uretim kosusu 29 Kas).
        "cleaner",
        "cleaners",
        "cleaning",
        "living",
        "room",
        "bedroom",
        "office",
        "kitchen",
        "travel",
        "outdoor",
        "indoor",
        "home",
        "car",
        "suitable",
        "gift",
        "model",
        "game",
        "games",
        # Platform/surum sozu: aksesuar degil (uretim kosusu 30 Kas: watch -> android, ios).
        "android",
        "ios",
        "series",
    }
)
#: Niteleyici: tek basina onerilmez, ardindaki adla obek olur ("main brush", "side brush").
MODIFIERS = frozenset(
    {"main", "side", "front", "rear", "top", "bottom", "inner", "outer", "ana", "yan", "arka"}
)
_TOKEN = re.compile(r"[a-z0-9äß]+")
_TURKISH = re.compile(r"[ışğçİŞĞÇüöÜÖ]")
#: Almanca: a-umlaut/eszett ya da Almanca islev sozu ("für", "mit", "Stück"); u/o-umlaut tek basina
#: Turkce de olabilir ("Süpürge").
_GERMAN = re.compile(
    r"[äÄß]|(^|[^a-zäöüß])(für|mit|und|stück|ersatz|passend|zubehör)($|[^a-zäöüß])", re.I
)
_HAS_DIGIT = re.compile(r"\d")


@dataclass
class TitleRow:
    product_id: int
    title: str
    price: int | None
    currency: str | None = None


@dataclass
class _Acc:
    titles: set[int] = field(default_factory=set)
    compat: int = 0
    prices: list[int] = field(default_factory=list)
    turkish: int = 0
    german: int = 0
    samples: list[int] = field(default_factory=list)


@dataclass(frozen=True)
class Candidate:
    type_id: str
    surface: str
    lang: str
    score: float
    stats: dict[str, object]


def _ngrams(tokens: Sequence[str], start: int, brands: frozenset[str]) -> Iterable[str]:
    """`start`'tan baslayan 1 ve 2 belirtecli obekler (gecerli olanlar).

    Niteleyici ("main") tek basina onerilmez, ardindaki adla obek olur; marka sozu hic onerilmez.
    """
    first = tokens[start] if start < len(tokens) else None
    if first is None or first in brands:
        return
    second = tokens[start + 1] if start + 1 < len(tokens) else None
    second_ok = second is not None and _useful(second) and second not in brands
    if first in MODIFIERS:
        if second_ok:
            yield f"{first} {second}"
        return
    if not _useful(first):
        return
    yield first
    if second_ok:
        yield f"{first} {second}"


def _upper_quartile(values: Sequence[int]) -> float:
    ordered = sorted(values)
    return float(ordered[min(len(ordered) - 1, (3 * len(ordered)) // 4)])


def _known(gram: str, known: frozenset[str]) -> bool:
    """Bilinen yuzey ya da onun cekimi ("hortum" -> "hortumu"): yeniden onerilmez."""
    if gram in known:
        return True
    return any(len(k) >= 4 and (gram.startswith(k) or k.startswith(gram)) for k in known)


def _useful(token: str) -> bool:
    return (
        len(token) >= 3
        and token not in STOP
        and token not in COMPAT
        and token not in PRE
        and not _HAS_DIGIT.search(token)
    )


def mine_type(
    type_id: str,
    type_pattern: re.Pattern[str],
    rows: Sequence[TitleRow],
    known_surfaces: frozenset[str],
    strip: str | None,
    *,
    min_support: int = 15,
    top: int = 20,
    min_score: float = 0.35,
    brands: frozenset[str] = frozenset(),
) -> list[Candidate]:
    """Bir turun basliklarindan aday listesi (puana gore, en cok `top`)."""
    acc: dict[str, _Acc] = defaultdict(_Acc)
    heads: list[tuple[TitleRow, list[list[str]], bool]] = []
    for row in rows:
        head = rule_head(row.title, strip)
        tokens = _TOKEN.findall(head)
        # Tur eslesmesinin bitisinden sonraki belirtecler (cok kelimeli tur "power bank" dahil).
        tails = [_TOKEN.findall(head[m.end() :])[:3] for m in type_pattern.finditer(head)]
        if not tails:
            continue
        tails += [tokens[i + 1 : i + 4] for i, t in enumerate(tokens) if t in PRE]
        heads.append((row, tails, any(t in COMPAT for t in tokens)))
    n = len(heads)
    if n == 0:
        return []
    base_compat = sum(1 for _, _, c in heads if c) / n
    # Fiyat karsilastirmasi tek para biriminde: turun en sik para birimi (TRY/USD karisik olabilir).
    currencies = [r.currency for r, _, _ in heads if r.price and r.price > 0]
    currency = max(set(currencies), key=currencies.count) if currencies else None
    all_prices = [
        r.price for r, _, _ in heads if r.price and r.price > 0 and r.currency == currency
    ]
    base_price = _upper_quartile(all_prices) if all_prices else None

    for row, tails, compat in heads:
        seen: set[str] = set()
        for tail in tails:
            # En fazla bir belirtec ara: tur/isaretten sonraki ilk ya da ikinci belirtec.
            for pos in (0, 1):
                for gram in _ngrams(tail, pos, brands):
                    if (
                        gram in seen
                        or _known(gram, known_surfaces)
                        or type_pattern.search(f" {gram} ")
                    ):
                        continue
                    seen.add(gram)
                    a = acc[gram]
                    a.titles.add(row.product_id)
                    a.compat += 1 if compat else 0
                    if row.price and row.price > 0 and row.currency == currency:
                        a.prices.append(row.price)
                    german = bool(_GERMAN.search(row.title))
                    a.german += 1 if german else 0
                    a.turkish += 1 if not german and _TURKISH.search(row.title) else 0
                    if len(a.samples) < 20:
                        a.samples.append(row.product_id)

    out: list[Candidate] = []
    for gram, a in acc.items():
        support = len(a.titles)
        if support < min_support:
            continue
        compat_rate = a.compat / support
        lift = compat_rate / max(base_compat, 0.02)
        price_ratio = statistics.median(a.prices) / base_price if a.prices and base_price else None
        price_part = None if price_ratio is None else 1.0 - min(price_ratio, 1.0)
        score = compat_rate if price_part is None else 0.5 * compat_rate + 0.5 * price_part
        # Destek arttikca guven artar; az destekli aday asagi ceker (log olcekli, 100'de doygun).
        score *= min(1.0, math.log10(support) / 2.0)
        if score < min_score:
            continue
        lang = "de" if a.german * 2 >= support else "tr" if a.turkish * 2 >= support else "en"
        out.append(
            Candidate(
                type_id=type_id,
                surface=gram,
                lang=lang,
                score=round(score, 4),
                stats={
                    "support": support,
                    "n_type": n,
                    "compat_rate": round(compat_rate, 4),
                    "base_compat_rate": round(base_compat, 4),
                    "lift": round(lift, 3),
                    "price_ratio": None if price_ratio is None else round(price_ratio, 3),
                    "match": "stem" if lang == "tr" else "word",
                    "samples": a.samples,
                    "miner_version": MINER_VERSION,
                },
            )
        )
    out.sort(key=lambda c: (-c.score, c.surface))
    return out[:top]
