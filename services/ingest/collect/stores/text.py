"""Folding shared by the address index and demand matching (both sides must agree)."""

from __future__ import annotations

import re
import unicodedata
from urllib.parse import unquote, urlsplit

_FOLD = str.maketrans("ıİşŞğĞüÜöÖçÇ", "iissgguuoocc")
_WORD = re.compile(r"[a-z0-9]+")
#: Words that describe the wish, not the product.
_STOPWORDS = (
    "ve ile icin bir en cok az tl lira alti ustu arasi fiyat fiyati model modeli urun "
    "ariyorum istiyorum lazim oneri onerir misin bana olan olsun uygun"
)
STOPWORDS = frozenset(_STOPWORDS.split())


def fold(text: str) -> str:
    text = text.translate(_FOLD).casefold()
    text = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in text if not unicodedata.combining(ch))


def words(text: str) -> list[str]:
    return _WORD.findall(fold(text))


def address_text(url: str) -> str:
    return " ".join(words(unquote(urlsplit(url).path)))


def query_tokens(query: str) -> list[str]:
    """Words every candidate address must contain; empty when the query is too vague."""
    tokens = [
        word
        for word in dict.fromkeys(words(query))
        if word not in STOPWORDS and (len(word) >= 3 or (word.isdigit() and len(word) == 2))
    ]
    # A lone number would match ids inside addresses.
    return tokens[:6] if any(not token.isdigit() for token in tokens) else []
