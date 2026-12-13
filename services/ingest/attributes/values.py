"""Deger normalizasyonu (karar 0293): ham ozellik metni -> kanonik deger.

Saf ve veritabansiz. Kaynak bagimsizdir: Trendyol bilgisi yalniz `data/trendyol_attribute_map.tsv`
icindedir. Hicbir yerde model cagrisi yoktur; ayni girdi ayni sonucu verir.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

_TR_ASCII = str.maketrans("çğıöşü", "cgiosu")

#: Deger bos/bilinmiyor anlamina gelir: yazilmaz, nedeni raporlanir.
UNSPECIFIED = frozenset(
    {
        "belirtilmemis",
        "bilinmiyor",
        "ek-ozellik-mevcut-degil",
        "parca-mevcut-degil",
        "mevcut-degil",
    }
)

#: Birim ailesi -> {yazilis: hedef birime carpan}. Hedef birim aile adidir.
UNITS: dict[str, dict[str, float]] = {
    "gb": {"gb": 1, "tb": 1000, "mb": 0.001},  # 1 TB = 1000 GB (uretici pazarlama kurali)
    "inch": {"inc": 1, "inch": 1, "in": 1, "''": 1, '"': 1},
    "hz": {"hz": 1, "khz": 1000, "mhz": 1_000_000},
    "ghz": {"ghz": 1, "mhz": 0.001},
    "mah": {"mah": 1, "ah": 1000},
    "w": {"w": 1, "watt": 1, "kw": 1000},
    "v": {"v": 1, "volt": 1},
    "cm": {"cm": 1, "mm": 0.1, "m": 100},
    "m": {"m": 1, "cm": 0.01, "mm": 0.001},
    "kg": {"kg": 1, "g": 0.001, "gr": 0.001},
    "l": {"l": 1, "lt": 1, "litre": 1, "ml": 0.001},
    "ml": {"ml": 1, "l": 1000, "lt": 1000, "cl": 10},
    "months": {"ay": 1, "yil": 12, "sene": 12},
    "min": {"dk": 1, "dak": 1, "dakika": 1, "saat": 60, "sa": 60, "sn": 1 / 60},
    "mp": {"mp": 1, "megapiksel": 1},
    "db": {"db": 1, "dba": 1},
    "rpm": {"d/dk": 1, "rpm": 1, "devir": 1},
    "count": {"adet": 1, "nesil": 1, "cekirdek": 1, "kamera": 1},
}

_IGNORED_WORDS = frozenset({"ile", "ila", "arasi", "den", "dan"})
_NUM = re.compile(r"\d+(?:[.,]\d+)*")
_WORD = re.compile(r"[a-z]+(?:/[a-z]+)?|''|\"")
_MIN_WORDS = re.compile(r"\b(?:ve )?(?:ustu|ustunde|uzeri|uzerinde|fazlasi)\b")
_MAX_WORDS = re.compile(r"\b(?:ve )?(?:alti|altinda|asagisi)\b")
_THOUSANDS = re.compile(r"\d{1,3}(?:\.\d{3})+")
_LIST_SPLIT = re.compile(r"\s+[–—-]\s+|\s*[,;/]\s*|\s+ve\s+")
_TRUE = frozenset({"var", "evet", "destekliyor", "mevcut", "vardir", "true"})
_FALSE = frozenset({"yok", "hayir", "desteklemiyor", "yoktur", "false"})

# Kaynaklar arasi es anlamlilar (anahtar -> {slug: kanonik slug}). Kucuk ve acikca belgelidir.
_ALIASES: dict[str, dict[str, str]] = {
    "color": {
        "black": "siyah",
        "white": "beyaz",
        "silver": "gumus",
        "gray": "gri",
        "grey": "gri",
        "blue": "mavi",
        "red": "kirmizi",
        "green": "yesil",
        "gold": "altin",
        "pink": "pembe",
        "brown": "kahverengi",
        "navy": "lacivert",
        "beige": "bej",
        "yellow": "sari",
        "orange": "turuncu",
        "purple": "mor",
        "multicolor": "cok-renkli",
    },
    "os": {
        "free-dos-isletim-sistemi-yok": "freedos",
        "free-dos": "freedos",
        "mac-os": "macos",
        "windows-11": "windows",
        "windows-10": "windows",
    },
    "fit": {"bodycone": "bodycon"},
    "silhouette": {"bodycone": "bodycon"},
    "connectivity": {"type-c": "usb-c", "usb-type-c": "usb-c"},
    "charge_port": {"usb-type-c": "usb-c", "type-c": "usb-c"},
    "headphone_port": {"usb-type-c": "usb-c", "type-c": "usb-c"},
}


@dataclass(frozen=True)
class Value:
    """Kanonik deger: tam olarak biri dolu (sayi / metin / mantiksal / liste).

    Sayi anlamlari AYRIDIR (`kind`): `exact` (15,6), `range` (2 - 4 kg: deger bu araliktadir ya da
    arac bu araligi destekler), `alternatives` (50 Hz / 60 Hz: ayri secenekler, ARADAKI degerler
    gecerli degildir), `min` ("12+", "20 MP ve ustu": alt sinir), `max` ("4 GB ve alti": ust sinir).
    """

    text: str | None = None
    number: float | None = None
    number_max: float | None = None  # aralik ise ust sinir
    bound: str | None = None  # 'min' ("ve ustu", "12+") | 'max' ("ve alti")
    unit: str | None = None
    boolean: bool | None = None
    tokens: tuple[str, ...] = ()
    alternatives: tuple[float, ...] = ()  # sirali, en az 2; `number` bos

    @property
    def kind(self) -> str:
        if self.alternatives:
            return "alternatives"
        if self.number is not None:
            if self.bound is not None:
                return self.bound
            return "range" if self.number_max is not None else "exact"
        if self.boolean is not None:
            return "boolean"
        return "list" if self.tokens else "text"


@dataclass(frozen=True)
class Failure:
    reason: str  # unspecified | unparsed | unit_mismatch | unit_missing


def tr_lower(text: str) -> str:
    return text.replace("İ", "i").replace("I", "ı").lower()


def ascii_fold(text: str) -> str:
    """'Çok Renkli' -> 'cok renkli' (Turkce I/i dogru; birlesik isaretler atilir)."""
    lowered = tr_lower(text).translate(_TR_ASCII)
    decomposed = unicodedata.normalize("NFKD", lowered)
    return "".join(c for c in decomposed if not unicodedata.combining(c))


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9.+]+", "-", ascii_fold(text)).strip("-")


def clean(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _to_float(token: str) -> float:
    if _THOUSANDS.fullmatch(token):
        return float(token.replace(".", ""))
    return float(token.replace(",", "."))


def parse_number(raw: str, unit: str, *, bare_ok: bool = False) -> Value | Failure:
    """'15,6 inç' -> exact; '2 - 4 kg' -> range; '50 Hz / 60 Hz' -> alternatives;
    '4 GB ve alti' -> max; '12+' -> min. Sayi icermeyen metin ('Paylasimli') -> non_numeric."""
    s = ascii_fold(raw)
    if not re.search(r"\d", s):
        return Failure("non_numeric")
    bound: str | None = None
    if _MIN_WORDS.search(s):
        bound, s = "min", _MIN_WORDS.sub(" ", s)
    elif _MAX_WORDS.search(s):
        bound, s = "max", _MAX_WORDS.sub(" ", s)
    # "12+", "5+ L", "3.2 GHz +", "+5" alt sinirdir; "3+3+1+1" degildir (arkasindan sayi gelir).
    if re.search(r"(?<=\d)\s*\+(?!\s*\d)|^\s*\+|\+\s*$", s):
        bound = bound or "min"
        s = s.replace("+", " ")
    numbers = _NUM.findall(s)
    if not numbers or len(numbers) > 6:
        return Failure("unparsed")
    kind = "exact"
    if len(numbers) >= 2:
        if bound is not None:
            return Failure("unparsed")
        separators = set()
        position = 0
        for first, second in zip(numbers, numbers[1:], strict=False):
            start = s.index(first, position) + len(first)
            end = s.index(second, start)
            gap = _WORD.sub(" ", s[start:end])  # birim sozcukleri ("d/dk", "hz") ayirac degildir
            separators.add("/" if "/" in gap else "-" if "-" in gap else "?")
            position = end
        if separators == {"-"} and len(numbers) == 2:
            kind = "range"
        elif separators == {"/"}:
            kind = "alternatives"
        else:
            return Failure("unparsed")
    words = [w for w in _WORD.findall(_NUM.sub(" ", s)) if w not in _IGNORED_WORDS]
    seen = set(words)
    table = UNITS[unit]
    if not seen:
        if not bare_ok:
            return Failure("unit_missing")
        factor = 1.0
    elif len(seen) > 1:
        return Failure("unit_mismatch")
    else:
        factor = table.get(next(iter(seen)))  # type: ignore[assignment]
        if factor is None:
            return Failure("unit_mismatch")
    converted = [round(_to_float(n) * factor, 6) for n in numbers]
    if kind == "alternatives":
        distinct = tuple(sorted(set(converted)))
        if len(distinct) == 1:
            return Value(number=distinct[0], unit=unit)
        return Value(alternatives=distinct, unit=unit)
    low = converted[0]
    high: float | None = None
    if kind == "range":
        high = converted[1]
        if high < low:
            low, high = high, low
        if high == low:
            high = None
    return Value(number=low, number_max=high, bound=bound, unit=unit)


def parse_boolean(raw: str) -> Value | Failure:
    word = slug(raw)
    if word in _TRUE:
        return Value(boolean=True)
    if word in _FALSE:
        return Value(boolean=False)
    return Failure("unparsed")


def parse_enum(key: str, raw: str) -> Value | Failure:
    if key == "origin_country":
        code = clean(raw).upper()
        return Value(text=code) if re.fullmatch(r"[A-Z]{2}", code) else Failure("unparsed")
    value = slug(raw)
    if not value or len(value) > 80:
        return Failure("unparsed")
    if value in UNSPECIFIED:
        return Failure("unspecified")
    return Value(text=_ALIASES.get(key, {}).get(value, value))


def parse_text(key: str, raw: str) -> Value | Failure:
    text = clean(raw)
    if not text or len(text) > 200:
        return Failure("unparsed")
    if slug(text) in UNSPECIFIED:
        return Failure("unspecified")
    if key == "resolution":
        match = re.search(r"(\d{3,5})\s*[xX×]\s*(\d{3,5})", text)
        if not match:
            return Failure("unparsed")
        return Value(text=f"{match.group(1)}x{match.group(2)}")
    lowered = tr_lower(text)
    # "%100 Pamuk" ve "100% Pamuk" ayni sey.
    lowered = re.sub(r"%\s*(\d+)", r"\1%", lowered)
    return Value(text=lowered)


def parse_list(key: str, raw: str) -> Value | Failure:
    aliases = _ALIASES.get(key, {})
    tokens: list[str] = []
    for part in _LIST_SPLIT.split(clean(raw)):
        item = aliases.get(slug(part), slug(part))
        if item and item not in UNSPECIFIED and item not in tokens:
            tokens.append(item)
    return Value(tokens=tuple(tokens)) if tokens else Failure("unparsed")


def parse_value(
    key: str, value_type: str, unit: str | None, bare_ok: bool, raw: str
) -> Value | Failure:
    if slug(raw) in UNSPECIFIED:
        return Failure("unspecified")
    if value_type == "number":
        assert unit is not None
        return parse_number(raw, unit, bare_ok=bare_ok)
    if value_type == "boolean":
        return parse_boolean(raw)
    if value_type == "enum":
        return parse_enum(key, raw)
    if value_type == "list":
        return parse_list(key, raw)
    return parse_text(key, raw)
