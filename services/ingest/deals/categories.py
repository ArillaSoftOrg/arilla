"""Page sections. Allow-list by category root: an unknown or missing category is never shown."""

from __future__ import annotations

import re

#: Section key -> category path roots. Mirrored by `packages/core/src/price-drops/categories.ts`.
SECTION_ROOTS: dict[str, tuple[str, ...]] = {
    "moda": ("moda", "giyim", "ayakkabi", "aksesuar"),
    "elektronik": ("elektronik",),
    "kozmetik": ("kozmetik-kisisel-bakim", "saglik-kozmetik"),
    "ev-yasam": ("ev-yasam", "ev-mobilya", "banyo-yapi-hirdavat"),
    "spor-outdoor": ("spor-outdoor",),
    "anne-bebek": ("anne-bebek", "anne-bebek-cocuk"),
    "otomotiv": ("otomobil-motosiklet", "oto-bahce"),
    "bahce": ("bahce-elektrikli-el-aletleri",),
    "hobi-kitap": ("hobi-eglence", "kitap", "kitap-muzik-hobi", "kirtasiye-ofis-malzemeleri"),
    "petshop": ("petshop",),
    "supermarket": ("supermarket",),
}
_BY_ROOT = {root: key for key, roots in SECTION_ROOTS.items() for root in roots}

#: Intimate and adult products are not surfaced on a public list.
_SENSITIVE_PATH = re.compile(r"ic-giyim|mayo|bikini|cinsel|erotik|yetiskin")
_SENSITIVE_TITLE = re.compile(
    r"\b(sütyen|sutyen|külot|kulot|iç çamaşır\w*|erotik|vibratör\w*|prezervatif\w*|seks|sexy?"
    r"|lingerie|fantezi (gecelik|giyim)|penis|vajina\w*)\b",
    re.IGNORECASE,
)


def section_of(path: str | None, title: str) -> str | None:
    if not path or _SENSITIVE_PATH.search(path) or _SENSITIVE_TITLE.search(title):
        return None
    return _BY_ROOT.get(path.split("/", 1)[0])
