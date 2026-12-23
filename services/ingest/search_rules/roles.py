"""Urun rolu (karar 0225): yayinlanmis kural setinin HAZIR desenleriyle urun basina aksesuar/parca
rolu.

Desenler TypeScript yayininda uretilir (`search_rule_set.compiled.product_role`); burada derleyici
YOKTUR,
yalniz basligin asil adi (`rule_head`) TS ile ayni bicimde uretilir. Esdegerlik `docs/eval-data/
rule-head-parity.json` fiksturuyle iki dilde de test edilir.

Sorgusuz rol yalniz konumsal kanit kullanir (tur->sinif bitisikligi, on/arka uyumluluk isareti, DE
bilesik,
global guclu yuzey); "sinif var, tur yok" kaniti sorgu baglaminda anlamlidir, urun duzeyinde
kullanilmaz.
Saf fonksiyonlar; veritabani `run.py`'dedir.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

from curate.text import fold

_PLUS = re.compile(r"\s*[+]\s*")
# Karar 0298: tek harflik satici kodu ve "cpu+gpu" kutu icerigi ayraci degildir.
_SELLER_PREFIX_PLUS = re.compile(r"(^|[^a-z0-9])([a-z])[+]")
_CPU_PLUS_GPU = re.compile(r"cpu\s*[+]\s*gpu")
# "compatible with <cihaz>" uyumluluk hedefidir, " with " kesmesine girmez (TS `COMPATIBLE_DEVICE`).
_COMPATIBLE_DEVICE = re.compile(
    r"compatible with (([a-z0-9]+[^a-z0-9]+){0,3}(iphone|ipad|phone|smartphone|apple))"
)
_GIFT_OR_ADJECTIVAL = re.compile(
    r"([a-z0-9]+ ){0,2}(hediyesi|hediyeli|hediye)( [a-z0-9]+){0,2}"
    r"|(kilif|kablo|adaptor|sarj|aksesuar|koruyucu|tutucu|aski)(li|lu|siz|suz)($|[^a-z0-9])"
)

#: Sinif turu -> `product_search_role.role` (0 yazilmaz: ana urun).
KIND_ROLE: dict[str, int] = {
    "accessory": 1,
    "part": 2,
    "consumable": 3,
    "sample": 4,
    "empty_container": 5,
    "cover": 6,
}

#: Kanit turu -> guven (0-100). Tur bitisikligi ve DE bilesik en guclu; arka isaret en zayif.
TAG_CONFIDENCE: dict[str, int] = {
    "compound": 90,
    "type_adjacent": 90,
    "global": 85,
    "pre_marker": 80,
    "post_marker": 70,
}


def title_head(title: str) -> str:
    """TS `titleHead` / SQL `accessoryHeadExpr` karsiligi."""
    text = _SELLER_PREFIX_PLUS.sub(r"\1\2 ", fold(title))
    text = _CPU_PLUS_GPU.sub("cpu gpu", text)
    folded = _COMPATIBLE_DEVICE.sub(r"compatible for \1", _PLUS.sub(" with ", text))
    at = folded.find(" with ")
    head = folded if at == -1 else folded[:at]
    return _GIFT_OR_ADJECTIVAL.sub(" ", head)


@lru_cache(maxsize=256)
def _compiled(pattern: str) -> re.Pattern[str]:
    return re.compile(pattern)


def rule_head(title: str, strip: str | None) -> str:
    """TS `ruleHead` karsiligi: asil ad + sinif govdelerinin sifat bicimleri silinir."""
    head = title_head(title)
    return head if not strip else _compiled(strip).sub(" ", head)


@dataclass(frozen=True)
class RoleRule:
    rule_id: str
    type_id: str | None
    class_id: str
    role: int
    clauses: tuple[tuple[str, re.Pattern[str]], ...]


@dataclass(frozen=True)
class RoleSet:
    version: int
    strip: str | None
    rules: tuple[RoleRule, ...]


class CompiledSetError(ValueError):
    """Derlenmis icerik bu surumle okunamiyor (yayin TS tarafinda dogrulanir; savunma)."""


def role_set(version: int, compiled: dict[str, Any]) -> RoleSet:
    """`search_rule_set.compiled` -> `RoleSet`. Bicim disi icerik hata verir (yazim yapilmaz)."""
    if not isinstance(compiled, dict) or compiled.get("schema") != 1:
        raise CompiledSetError("compiled.schema 1 degil")
    section = compiled.get("product_role")
    if not isinstance(section, dict) or not isinstance(section.get("rules"), list):
        raise CompiledSetError("compiled.product_role yok")
    strip = section.get("strip")
    if strip is not None and not isinstance(strip, str):
        raise CompiledSetError("strip metin degil")
    rules: list[RoleRule] = []
    for item in section["rules"]:
        kind = item.get("class_kind")
        if kind not in KIND_ROLE:
            raise CompiledSetError(f"bilinmeyen sinif turu: {kind!r}")
        clauses = tuple(
            (c["tag"], _compiled(c["match"]))
            for c in item.get("clauses", [])
            if c.get("tag") in TAG_CONFIDENCE and isinstance(c.get("match"), str)
        )
        if clauses:
            rules.append(
                RoleRule(
                    rule_id=str(item["rule_id"]),
                    type_id=item.get("type_id"),
                    class_id=str(item["class_id"]),
                    role=KIND_ROLE[kind],
                    clauses=clauses,
                )
            )
    return RoleSet(version=version, strip=strip, rules=tuple(rules))


@dataclass(frozen=True)
class ProductRole:
    role: int
    host_type: str | None
    class_id: str
    confidence: int
    rule_id: str


def product_role(title: str, roles: RoleSet) -> ProductRole | None:
    """Basligin rolu; ana urunse None. En guvenli kanit secilir (esitlikte tur bagli kural once)."""
    head = rule_head(title, roles.strip)
    best: ProductRole | None = None
    for rule in roles.rules:
        for tag, pattern in rule.clauses:
            if not pattern.search(head):
                continue
            found = ProductRole(
                role=rule.role,
                host_type=rule.type_id,
                class_id=rule.class_id,
                confidence=TAG_CONFIDENCE[tag],
                rule_id=rule.rule_id,
            )
            if (
                best is None
                or found.confidence > best.confidence
                or (
                    found.confidence == best.confidence
                    and best.host_type is None
                    and found.host_type is not None
                )
            ):
                best = found
    return best
