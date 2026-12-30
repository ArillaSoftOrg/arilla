"""Metin katlama ve terim eslestirme (saf fonksiyonlar: ag yok, veritabani yok).

Katlama, `0019_product_title_fold_trgm.sql` indeksindeki SQL ifadesiyle AYNIDIR:
`lower(translate(title, 'ıİIŞşÇçĞğÖöÜüÂâÎîÛû', 'iiissccggoouuaaiiuu'))`. Boylece aday
suzgeci (SQL, indeksli) ile puanlayici (Python) ayni metni gorur.
"""

from __future__ import annotations

import re
from functools import lru_cache

_FOLD_FROM = "ıİIŞşÇçĞğÖöÜüÂâÎîÛû"
_FOLD_TO = "iiissccggoouuaaiiuu"
_FOLD_TABLE = str.maketrans(_FOLD_FROM, _FOLD_TO)

#: Turkce CEKIM ekleri (katlanmis metin): cogul + iyelik + hal. Turetme ekleri
#: (-li/-lik/-siz) BILEREK yok: "eldivenli elbise" eldiven, "havlupan" havlu degildir.
_PLURAL = r"(?:lar|ler)?"
# 1. tekil iyelik (-im/-um) yok: urun basliginda gecmez, "tul" -> "tulum" uretirdi.
_POSSESSIVE = r"(?:si|su|in|un|i|u)?"
_CASE = r"(?:n?[dt][ae]n?|[yn]?[aeiu]|n[iu]n|y?l[ae])?"
_SUFFIXES = _PLURAL + _POSSESSIVE + _CASE
#: Unsuz yumusamasi (unlu ile baslayan ek onunde): kazak -> kazagi, kitap -> kitabi.
_SOFTENED = {"k": "g", "p": "b", "t": "d"}
_SOFTEN_MIN_LENGTH = 4


def fold(text: str) -> str:
    """Kucuk harf + Turkce karakterleri ASCII'ye katla (SQL katlamasiyla ayni)."""
    return text.translate(_FOLD_TABLE).lower()


def _stem(term: str) -> str:
    return fold(term).rstrip("$*").strip()


def sql_pattern(term: str) -> str:
    """Terimin SQL `LIKE` kalibi (katlanmis metin uzerinde, indeksli on suzgec).
    On suzgec UST KUMEDIR: kesin karar `term_regex`indir. Yumusayabilen son harf atilir."""
    plain = _stem(term)
    last = plain.split()[-1]
    if not term.endswith("*") and len(last) >= _SOFTEN_MIN_LENGTH and last[-1] in _SOFTENED:
        plain = plain[:-1]
    return "%" + plain.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def _word(word: str) -> str:
    """Son kelime: kendisi + cekim eki, ya da yumusamis govde + unluyle baslayan ek."""
    plain = re.escape(word) + _SUFFIXES
    if len(word) >= _SOFTEN_MIN_LENGTH and word[-1] in _SOFTENED:
        softened = re.escape(word[:-1] + _SOFTENED[word[-1]]) + r"(?=[aeiu])" + _SUFFIXES
        return f"(?:{plain}|{softened})"
    return plain


@lru_cache(maxsize=4096)
def term_regex(term: str) -> re.Pattern[str]:
    """Terim -> regex.

    - Duz terim (ve eski "$" yazimi): TAM kelime + olasi cekim eki; "havlu" "havlupan"i,
      "polar" "polarize"i yakalamaz.
    - "*" ile biten: bilerek govde eslesmesi ("hyaluron*" -> "hyaluronik").
    - Bosluklu terim: kelimeler arasi bosluk/tire/kosegen esnek; ek yalniz SON kelimede.
    """
    plain = _stem(term)
    parts = plain.split()
    head = [re.escape(part) for part in parts[:-1]]
    if term.endswith("*"):
        tail, end = re.escape(parts[-1]), ""
    else:
        tail, end = _word(parts[-1]), r"(?![a-z0-9])"
    body = r"[\s\-/]+".join([*head, tail])
    return re.compile(r"(?<![a-z0-9])" + body + end)


@lru_cache(maxsize=4096)
def _prefix_regex(term: str) -> re.Pattern[str]:
    if term.endswith("$"):
        return term_regex(term)
    body = r"[\s\-/]+".join(re.escape(part) for part in _stem(term).split())
    return re.compile(r"(?<![a-z0-9])" + body)


def matches(term: str, folded_text: str) -> bool:
    return term_regex(term).search(folded_text) is not None


def blocks(term: str, folded_text: str) -> bool:
    """Dislama terimi BILEREK genistir (kelime basi): "temizle" "temizleyici"yi de eler."""
    return _prefix_regex(term).search(folded_text) is not None


def count_matches(terms: tuple[str, ...] | list[str], folded_text: str) -> int:
    """Eslesen BENZERSIZ terim sayisi."""
    return sum(1 for term in terms if matches(term, folded_text))


#: Varyant/boyut/renk gurultusu: yakin-kopya tespitinde atilir.
_NOISE = re.compile(
    r"\b\d+([.,]\d+)?\s*(ml|gr|g|kg|cm|mm|lt|l|x|adet|li|lu|'li)?\b"
    r"|\bskt\b|\bindirim(i|li)?\b|\bset(i)?\b|\bspf\s*\d+\+*\b",
)
_COLORS = frozenset(
    {
        "siyah",
        "beyaz",
        "krem",
        "bej",
        "kahverengi",
        "kahve",
        "gri",
        "lacivert",
        "mavi",
        "yesil",
        "haki",
        "kirmizi",
        "bordo",
        "pembe",
        "mor",
        "sari",
        "turuncu",
        "camel",
        "antrasit",
        "gumus",
        "altin",
        "ekru",
        "taba",
    }  # fmt: skip
)
_TOKEN = re.compile(r"[a-z]{3,}")


def signature(title: str) -> frozenset[str]:
    """Yakin-kopya parmak izi: boyut/renk/sayi atilmis anlamli kelimeler."""
    cleaned = _NOISE.sub(" ", fold(title))
    return frozenset(t for t in _TOKEN.findall(cleaned) if t not in _COLORS)


#: Cinsiyet/yas belirteci: ayni temel urunun Erkek/Kadin/Unisex kopyalarini ayirir.
GENDER_TOKENS = frozenset({"erkek", "kadin", "unisex", "cocuk", "kiz"})
#: Aile parmak izi en az bu kadar anlamli kelime tasimali; kisa basliklar birlesmez.
MIN_FAMILY_TOKENS = 3


def family_signature(title: str) -> frozenset[str]:
    """`signature` eksi cinsiyet belirteclerinin etkisi. Yalniz TAM ESITLIK dostur:
    cinsiyet kelimesi disinda her sey ayni olan basliklar ayni urun ailesidir."""
    return signature(title) - GENDER_TOKENS


def same_family(a: frozenset[str], b: frozenset[str]) -> bool:
    return len(a) >= MIN_FAMILY_TOKENS and a == b


def jaccard(a: frozenset[str], b: frozenset[str]) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)
