"""Urun aciklamasi normalizasyonu (karar 0301): SAF, veritabansiz, model/ceviri YOK.

Ham aciklama DEGISTIRILMEZ (`source_product_snapshot.description_text`, yalnizca ekleme); burada
yalniz ondan TUREYEN, kaynaktan bagimsiz, deterministik bir gorunum uretilir. Normalize metin SADECE
kaynak metnin parcalarindan olusur (bilgi uretilmez; test: her blok ham metnin icinde bulunur).

Adimlar: (1) isaretleme temizligi: HTML (script/style/yorum atilir; baslik/paragraf/liste/tablo
anlami blok turu olarak korunur), varlik cozumleme, gorunmez/sifir genislikli karakterler;
(2) bloklara ayirma ve tur (heading | paragraph | list_item | spec | short_lines); (3) TEKRAR eden
uzun bloklar (>=4 sozcuk) ve yalniz-magaza-reklami bloklari (kargo, takip, iade, telefon/URL...)
ayiklanir -- teknik veri (sayi+birim) iceren blok reklam kokenli olsa da KORUNUR; (4) olgu
(fact) cikarimi: sayi+birim, olumsuzluk/kisit cumleleri, uyumluluk, paket icerigi; ham ve normalize
olgu kumeleri kiyaslanir (bilgi kaybi olcusu). (5) Baslik ve normalize ozelliklerle TUTARLILIK
kontrolu: aciklama HICBIR ZAMAN dogrulanmis urun bilgisi sayilmaz (`verification`: unverified).
"""

from __future__ import annotations

import hashlib
import html
import re
import unicodedata
from collections.abc import Mapping
from dataclasses import dataclass, field
from html.parser import HTMLParser

from attributes.values import UNITS, Value, ascii_fold

NORMALIZER_VERSION = 1
MAX_RAW_CHARS = 120_000

# --- (1) isaretleme ve gorunmez karakter temizligi --------------------------------------------

_INVISIBLE = re.compile("[​-‏‪-‮⁠-⁤⁦-⁩﻿­͏]")
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_SPACES = re.compile(r"[ \t\r\f\v  -   　]+")
_TAG = re.compile(r"</?[a-zA-Z][^>]*>|<!--.*?-->", re.S)

M_H, M_L, M_R = "", "", ""  # yapi isaretleri (ozel kullanim alani)
_BLOCK_TAGS = {"p", "div", "section", "article", "ul", "ol", "table", "thead", "tbody", "br"}
_SKIP_TAGS = {"script", "style", "noscript", "template", "svg", "iframe"}


class _Extractor(HTMLParser):
    """HTML -> satir tabanli metin; yapi isaretleri satir basi onekleriyle korunur."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._skip = 0
        self._cells: list[str] | None = None

    def handle_starttag(self, tag: str, attrs: list) -> None:
        if tag in _SKIP_TAGS:
            self._skip += 1
        elif self._skip:
            return
        elif tag in {"h1", "h2", "h3", "h4", "h5", "h6"}:
            self.parts.append("\n\n" + M_H)
        elif tag == "li":
            self.parts.append("\n" + M_L)
        elif tag == "tr":
            self._cells = []
        elif tag in {"td", "th"}:
            self.parts.append("")
        elif tag in _BLOCK_TAGS:
            self.parts.append("\n\n" if tag != "br" else "\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in _SKIP_TAGS:
            self._skip = max(0, self._skip - 1)
        elif self._skip:
            return
        elif tag == "tr" and self._cells is not None:
            row = [c.strip() for c in self._cells if c.strip()]
            if row:
                self.parts.append("\n" + M_R + " | ".join(row) + "\n")
            self._cells = None
        elif tag in {"td", "th"} and self._cells is not None:
            self._cells.append("")
        elif tag in {"h1", "h2", "h3", "h4", "h5", "h6", "p", "div", "li", "ul", "ol", "table"}:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if self._skip:
            return
        if self._cells is not None:
            if not self._cells:
                self._cells.append("")
            self._cells[-1] += data
        else:
            self.parts.append(data)


def looks_like_html(raw: str) -> bool:
    return bool(_TAG.search(raw))


def clean_markup(raw: str) -> str:
    """Ham metin/HTML -> satir tabanli duz metin (yapi onekleri: \Hbaslik, \Lliste,
    \Rtablo satiri). HTML degilse yalniz karakter temizligi uygulanir."""
    text = re.sub("[-]", "", raw[:MAX_RAW_CHARS])  # kaynak isaret taklit edemez
    if looks_like_html(text):
        parser = _Extractor()
        parser.feed(
            _TAG.sub(lambda m: m.group(0) if not m.group(0).startswith("<!--") else "", text)
        )
        parser.close()
        text = "".join(parser.parts)
    elif "&" in text:
        text = html.unescape(text)
    text = unicodedata.normalize("NFC", text)
    text = _INVISIBLE.sub("", text)
    text = _CONTROL.sub("", text)
    text = _SPACES.sub(" ", text)
    text = re.sub(r" ?\n ?", "\n", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


# --- (2) bloklar -----------------------------------------------------------------------------

_BULLET = re.compile(r"^\s*(?:[•●▪■◦‣▶►✔✓*]|[-–—]\s|\d{1,2}[.)]\s)\s*")
_INLINE_BULLET = re.compile(r"\s+[•●▪■◦‣]\s+")
_SPEC = re.compile(r"^([^:\n]{2,40}):\s*(.+)$")
_SENT_END = re.compile(r"[.!?…]$")

H, P, L, S, SL = "heading", "paragraph", "list_item", "spec", "short_lines"


@dataclass
class Block:
    type: str
    text: str
    key: str | None = None  # spec icin anahtar
    cells: list[str] | None = None  # tablo satiri hucreleri


def _words(text: str) -> int:
    return len(text.split())


def split_blocks(clean: str) -> list[Block]:
    blocks: list[Block] = []
    for raw_line in clean.split("\n"):
        line = raw_line.strip()
        if not line:
            continue
        if line.startswith(M_H):
            blocks.append(Block(H, line[len(M_H) :].strip()))
            continue
        if line.startswith(M_R):
            cells = [c.strip() for c in line[len(M_R) :].split("|")]
            blocks.append(Block(S, " | ".join(cells), key=cells[0], cells=cells))
            continue
        forced_list = line.startswith(M_L)
        if forced_list:
            line = line[len(M_L) :].strip()
        parts = _INLINE_BULLET.split(line)
        if len(parts) > 1:
            for part in parts:
                part = _BULLET.sub("", part).strip()
                if part:
                    blocks.append(Block(L, part))
            continue
        if forced_list or _BULLET.match(line):
            blocks.append(Block(L, _BULLET.sub("", line).strip()))
            continue
        spec = _SPEC.match(line)
        if spec and _words(spec.group(1)) <= 5 and not line.endswith((":", ".")):
            blocks.append(Block(S, line, spec.group(1).strip()))
            continue
        blocks.append(Block(P, line))
    return _classify_short_runs(blocks)


def _is_short(b: Block) -> bool:
    return (
        b.type == P and len(b.text) <= 80 and _words(b.text) <= 8 and not _SENT_END.search(b.text)
    )


def _classify_short_runs(blocks: list[Block]) -> list[Block]:
    """Ardisik kisa, cumle sonu olmayan satirlar: tablo/liste benzeri -> `short_lines` (yorum
    katilmaz, satirlar aynen korunur); tek kisa satir baslik olabilir (sonraki blok daha uzunsa)."""
    out: list[Block] = []
    i = 0
    while i < len(blocks):
        if not _is_short(blocks[i]):
            out.append(blocks[i])
            i += 1
            continue
        j = i
        while j < len(blocks) and _is_short(blocks[j]):
            j += 1
        run = blocks[i:j]
        if len(run) >= 3:
            out.extend(Block(SL, b.text) for b in run)
        else:
            nxt = blocks[j] if j < len(blocks) else None
            for k, b in enumerate(run):
                last = k == len(run) - 1
                is_heading = (
                    last and nxt is not None and (len(nxt.text) > len(b.text) or nxt.type in (L, S))
                )
                out.append(Block(H if is_heading or b.text.isupper() else SL, b.text))
        i = j
    return out


# --- (3) tekrar ve reklam --------------------------------------------------------------------

_AD_PATTERNS = [
    re.compile(p, re.I)
    for p in (
        r"\b(?:ücretsiz|bedava|hızlı|aynı gün)\s+kargo",
        r"\bkargo\s+(?:bedava|ücretsiz|bizden)",
        r"\bbizi\s+takip",
        r"\bmağazamız",
        r"\bmağazayı\s+takip",
        r"\bfavori(?:ye|lerinize)\s+ekle",
        r"\bwhatsapp\b",
        r"https?://|www\.",
        r"\b0?\s?\(?5\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}\b",
        r"\b(?:indirim\s+kodu|kupon)",
        r"\bstoklarla\s+sınırlı",
        r"\bfree\s+shipping",
        r"\bfollow\s+us\b",
        r"\bvisit\s+our\s+store",
        r"\bclick\s+here\b",
        r"\blimited\s+stock",
    )
]
_UNIT_TOKENS = (
    "gb|tb|mb|mah|ah|kw|w|v|hz|ghz|khz|mhz|ml|lt|l|cm|mm|kg|gr|g|mp|bar|kpa|dba|db|inç|inc|inch|"
    "dk|dak|saat|yıl|ay|adet|devir|rpm|kademe|derece|°c|watt|volt|litre|metre|m|%"
)
_FACT_NUM = re.compile(
    rf"(?<![\w.,])(\d+(?:[.,]\d+)?)\s*(?:{_UNIT_TOKENS}|[\"”″']{{1,2}})(?![a-zçğıöşü0-9])", re.I
)


def dedupe_key(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", ascii_fold(text)).strip()


def is_ad(text: str) -> bool:
    return (
        len(text) < 400 and not _FACT_NUM.search(text) and any(p.search(text) for p in _AD_PATTERNS)
    )


@dataclass
class Removed:
    reason: str  # duplicate | store_ad
    type: str
    text: str


def clean_blocks(blocks: list[Block]) -> tuple[list[Block], list[Removed]]:
    seen: set[str] = set()
    kept: list[Block] = []
    removed: list[Removed] = []
    for b in blocks:
        if b.type in (P, L, S) and is_ad(b.text):
            removed.append(Removed("store_ad", b.type, b.text))
            continue
        key = dedupe_key(b.text)
        if b.type in (P, L) and _words(b.text) >= 4 and len(b.text) >= 25:
            if key in seen:
                removed.append(Removed("duplicate", b.type, b.text))
                continue
            seen.add(key)
        kept.append(b)
    return kept, removed


# --- (4) olgular -----------------------------------------------------------------------------

_NEGATION = re.compile(
    r"\b(?:değildir|değil|önerilmez|yapılmaz|kullanılmaz|kullanmayınız|kullanmayın|yapmayınız|"
    r"yapmayın|uygun\s+değil|yoktur|içermez|bulunmaz|bulunmamaktadır|olmadan|asla|dikkat|uyarı|"
    r"yasaktır|çıkarılamaz|temas\s+ettirmeyiniz|do\s+not|don't|never|without|not\s+(?:suitable|"
    r"recommended|included)|cannot|warning|caution)\b",
    re.I,
)
_COMPAT = re.compile(
    r"\b(?:uyumlu|uyumludur|uyar|için\s+uygun|compatible|fits?\b|works\s+with)", re.I
)
_PACKAGE = re.compile(
    r"\b(?:paket\s+içeriği|kutu\s+içeriği|set\s+içeriği|takım\s+içeriği|ürün\s+içeriği|"
    r"kutuda|in\s+the\s+box|package\s+(?:includes|contents)|box\s+contents|içinde\s+bulunan)",
    re.I,
)
_MATERIAL = re.compile(
    r"\b(?:pamuk|polyester|elastan|viskon|deri|suni\s+deri|ahşap|mdf|suntalam|çelik|paslanmaz|"
    r"plastik|cam|seramik|alüminyum|bakır|silikon|kumaş|denim|keten|yün|cotton|leather|steel|"
    r"aluminium|aluminum|wood|plastic|glass)\b",
    re.I,
)
_USAGE = re.compile(
    r"\b(?:kullanım|kullanılır|kullanabilir|için\s+idealdir|amacıyla|hazırlamak|temizlik|"
    r"yıkanabilir|usage|use\s+for|suitable\s+for|ideal\s+for)\w*",
    re.I,
)


def _sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?…])\s+|\n+|\s+[•●▪■◦‣]\s+", text)
    parts = [_BULLET.sub("", p) for p in parts]
    return [p.strip() for p in parts if p.strip()]


def _norm_unit(unit: str) -> str:
    u = ascii_fold(unit).lower()
    return {"lt": "l", "litre": "l", "watt": "w", "volt": "v", "inc": "inch", "dak": "dk"}.get(u, u)


def facts_of(text: str) -> dict[str, list[str]]:
    """Olgu kumeleri (sirali, tekil): `numbers` (sayi+birim), `negations` (olumsuzluk/kisit
    cumleleri), `compat`, `package`, `materials`."""
    numbers: set[str] = set()
    for m in _FACT_NUM.finditer(text):
        raw = m.group(0)
        num = m.group(1).replace(",", ".")
        unit = _norm_unit(re.sub(r"^[\d.,\s]+", "", raw))
        numbers.add(f"{float(num):g}{unit}")
    negs, compat, package = set(), set(), set()
    for s in _sentences(text):
        if _NEGATION.search(s):
            negs.add(dedupe_key(s))
        if _COMPAT.search(s):
            compat.add(dedupe_key(s))
        if _PACKAGE.search(s):
            package.add(dedupe_key(s))
    materials = {ascii_fold(m.group(0)) for m in _MATERIAL.finditer(text)}
    return {
        "numbers": sorted(numbers),
        "negations": sorted(negs),
        "compat": sorted(compat),
        "package": sorted(package),
        "materials": sorted(materials),
    }


def coverage_of(blocks: list[Block], text: str) -> dict[str, bool]:
    facts = facts_of(text)
    low = ascii_fold(text)
    return {
        "has_specs": any(b.type == S for b in blocks) or len(facts["numbers"]) >= 3,
        "has_dimensions": bool(
            re.search(r"\b\d+\s*(?:x|\*)\s*\d+|\b(?:boyut|ebat|en|boy|yukseklik)\b", low)
        ),
        "has_material": bool(facts["materials"]),
        "has_usage": bool(_USAGE.search(text)),
        "has_compatibility": bool(facts["compat"]),
        "has_package_contents": bool(facts["package"]),
        "has_restrictions": bool(facts["negations"]),
    }


_TR_STOP = {
    "ve",
    "bir",
    "ile",
    "için",
    "bu",
    "da",
    "de",
    "çok",
    "olarak",
    "daha",
    "gibi",
    "olan",
    "her",
}
_EN_STOP = {"the", "and", "for", "with", "is", "of", "to", "in", "this", "your", "are", "a"}


def language_of(text: str) -> str:
    words = re.findall(r"[a-zçğıöşü]+", text.lower())
    tr = sum(1 for w in words if w in _TR_STOP) + sum(1 for c in text if c in "çğıöşüÇĞİÖŞÜ") // 3
    en = sum(1 for w in words if w in _EN_STOP)
    if not words or tr == en == 0:
        return "unknown"
    if tr and en and min(tr, en) / max(tr, en) > 0.35:
        return "mixed"
    return "tr" if tr >= en else "en"


# --- (5) ana ve ozelliklerle tutarlilik -------------------------------------------------------


@dataclass
class NormalizedDescription:
    status: str  # normalized | empty
    raw_hash: str | None
    raw_chars: int
    language: str
    text: str
    blocks: list[dict]
    removed: list[dict]
    facts_raw: dict[str, list[str]]
    facts_kept: dict[str, list[str]]
    lost_facts: dict[str, list[str]]
    metrics: dict
    coverage: dict[str, bool]
    flags: list[str] = field(default_factory=list)
    consistency: dict = field(default_factory=dict)
    verification: str = "unverified"
    normalizer_version: int = NORMALIZER_VERSION


def render(blocks: list[Block]) -> str:
    out: list[str] = []
    prev = ""
    for b in blocks:
        line = f"- {b.text}" if b.type == L else b.text
        sep = "\n" if (b.type in (L, SL, S) and prev in (L, SL, S) and b.type == prev) else "\n\n"
        out.append(sep + line if out else line)
        prev = b.type
    return "".join(out)


def tokens(text: str) -> int:
    return len(re.findall(r"\w+", text, re.U))


def normalize_description(raw: str | None) -> NormalizedDescription:
    if raw is None or not raw.strip():
        empty_facts: dict[str, list[str]] = {
            k: [] for k in ("numbers", "negations", "compat", "package", "materials")
        }
        return NormalizedDescription(
            "empty",
            None,
            0,
            "unknown",
            "",
            [],
            [],
            empty_facts,
            empty_facts,
            empty_facts,
            {"raw_chars": 0, "chars": 0, "raw_tokens": 0, "tokens": 0},
            {},
            ["empty_description"],
        )
    clean = clean_markup(raw)
    blocks = split_blocks(clean)
    kept, removed = clean_blocks(blocks)
    text = render(kept)
    facts_raw = facts_of(clean)
    facts_kept = facts_of(text)
    # Atilan bloklarin olgulari baska yerde ayni sekilde varsa kayip degildir.
    lost = {k: sorted(set(facts_raw[k]) - set(facts_kept[k])) for k in facts_raw}
    metrics = {
        "raw_chars": len(raw),
        "clean_chars": len(clean),
        "chars": len(text),
        "raw_tokens": tokens(raw),
        "tokens": tokens(text),
        "blocks_in": len(blocks),
        "blocks_out": len(kept),
        "removed_duplicate": sum(1 for r in removed if r.reason == "duplicate"),
        "removed_store_ad": sum(1 for r in removed if r.reason == "store_ad"),
        "char_reduction": round(1 - len(text) / max(len(clean), 1), 4),
        "fact_retention": _retention(facts_raw, lost),
    }
    flags: list[str] = []
    if looks_like_html(raw):
        flags.append("html_input")
    if len(text) < 40:
        flags.append("very_short")
    if any(lost.values()):
        flags.append("facts_lost")
    return NormalizedDescription(
        "normalized",
        hashlib.sha256(raw.encode("utf-8")).hexdigest(),
        len(raw),
        language_of(text),
        text,
        [{"type": b.type, "text": b.text, **({"key": b.key} if b.key else {})} for b in kept],
        [{"reason": r.reason, "type": r.type, "text": r.text[:300]} for r in removed],
        facts_raw,
        facts_kept,
        lost,
        metrics,
        coverage_of(kept, text),
        flags,
    )


def _retention(raw: dict[str, list[str]], lost: dict[str, list[str]]) -> float:
    total = sum(len(v) for v in raw.values())
    gone = sum(len(v) for v in lost.values())
    return 1.0 if total == 0 else round(1 - gone / total, 4)


def check_consistency(
    desc: NormalizedDescription,
    title: str,
    attributes: Mapping[str, Value],
) -> dict:
    """Aciklama olgularini baslik ve normalize ozelliklerle kiyaslar. Aciklama HICBIR ZAMAN
    dogrulanmis bilgi sayilmaz; celiski ya da dogrulanamayan durumda yalniz isaretlenir."""
    if desc.status == "empty":
        return {"status": "unverified", "reason": "no_description", "conflicts": [], "checked": []}
    by_unit: dict[str, set[float]] = {}
    for token in desc.facts_kept["numbers"]:
        m = re.match(r"^([\d.]+)(.*)$", token)
        if not m:
            continue
        number, unit = float(m.group(1)), m.group(2)
        for family, table in UNITS.items():
            if unit in table:
                by_unit.setdefault(family, set()).add(round(number * table[unit], 6))
    conflicts: list[dict] = []
    checked: list[str] = []
    for key, value in attributes.items():
        if value.number is None or value.unit is None or value.kind != "exact":
            continue
        described = by_unit.get(value.unit)
        if not described:
            continue
        checked.append(key)
        if round(value.number, 6) not in described:
            conflicts.append(
                {
                    "attribute": key,
                    "attribute_value": value.number,
                    "description_values": sorted(described),
                }
            )
    title_numbers = {m.group(1).replace(",", ".") for m in re.finditer(r"(\d+(?:[.,]\d+)?)", title)}
    status = (
        "conflict" if conflicts else ("consistent_with_attributes" if checked else "unverified")
    )
    return {
        "status": status,
        "conflicts": conflicts,
        "checked": checked,
        "title_numbers_missing_in_description": sorted(
            n
            for n in title_numbers
            if len(n) >= 3
            and not any(n in t for t in desc.facts_raw["numbers"])
            and n not in desc.text
        ),
    }
