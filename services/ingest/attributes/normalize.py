"""Ozellik normalizasyonu cekirdegi (karar 0293): saf, veritabansiz.

Girdi: kaynagin ham ozellik satirlari + urunun KAYNAK kategori yolu. Cikti: kanonik satirlar ve her
ham satir icin neden kaydi. Kategori farkindaligi: ayni kaynak anahtar kimligi kategoriye gore
farkli kanonik anahtara gidebilir (en uzun eslesen kapsam kazanir); birim korumasi: deger kanonik
anahtarin birim ailesine uymuyorsa YAZILMAZ (ornegin "16 GB" bir litre alanina).
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field

from attributes.values import Failure, Value, parse_value
from attributes.vocab import MapRow, VocabKey

#: Yazilabilir sonuc.
OK = "ok"
#: Eslesme `oneri`: deger cozuldu ama insan onayi bekliyor (yazilmaz).
PROPOSED = "proposed"
UNDECIDED = "undecided"  # inceleme satiri: karar yok
UNMAPPED = "unmapped"  # kaynak anahtar tabloda yok
OUT_OF_SCOPE = "out_of_scope"  # anahtar var ama bu kategori icin satir yok
CONFLICT = "conflict"  # ayni kanonik anahtara oncelikli baska deger yazildi
DUPLICATE = "duplicate"  # ayni kanonik anahtara ayni deger (zararsiz)
CONSISTENT = "consistent"  # oncelikli deger ile diger kaynagin sayi/aralik/siniri ortusuyor
#: Deger sorunlari (`values.Failure.reason`): unspecified | non_numeric | unparsed | unit_mismatch |
#: unit_missing.


def _intervals(value: Value) -> list[tuple[float, float]] | None:
    """Degerin kapsadigi parcalar: kesin/alternatif noktalar, aralik, sinirlar (sonsuz uclu)."""
    if value.alternatives:
        return [(a, a) for a in value.alternatives]
    if value.number is None:
        return None
    low = value.number
    high = value.number_max if value.number_max is not None else value.number
    if value.bound == "min":
        high = float("inf")
    elif value.bound == "max":
        low, high = float("-inf"), value.number
    return [(low, high)]


def _overlaps(first: Value, second: Value) -> bool:
    """Ayni birimde iki deger ortusuyorsa celismez (kesin deger bir kova/alternatifin icinde)."""
    a, b = _intervals(first), _intervals(second)
    if a is None or b is None or first.unit != second.unit:
        return False
    return any(x[0] <= y[1] and y[0] <= x[1] for x in a for y in b)


@dataclass(frozen=True)
class Normalized:
    key: str
    value: Value
    source_key_id: int
    source_key_name: str
    source_value: str
    map_state: str


@dataclass(frozen=True)
class Outcome:
    source_key_id: int
    source_key_name: str
    source_value: str
    status: str
    key: str | None = None


@dataclass
class Result:
    rows: list[Normalized] = field(default_factory=list)
    outcomes: list[Outcome] = field(default_factory=list)

    def status_counts(self) -> Counter[str]:
        return Counter(o.status for o in self.outcomes)


def _pick(candidates: list[MapRow], category_path: str) -> MapRow | None:
    for row in candidates:  # en uzun kapsam once
        if row.matches(category_path):
            return row
    return None


def normalize_attributes(
    attributes: Iterable[Mapping[str, object]],
    category_path: str,
    vocab: Mapping[str, VocabKey],
    key_map: Mapping[int, list[MapRow]],
    *,
    assume_proposed: bool = False,
) -> Result:
    """`attributes`: `[{keyId, keyName, valueName}]` (snapshot.attributes). `assume_proposed`:
    YALNIZ rapor/simulasyon; `oneri` satirlari yazilabilir sayilir (yazma yolunda KULLANILMAZ)."""
    result = Result()
    pending: list[tuple[int, Normalized, int]] = []  # (oncelik, satir, sonuc kaydi dizini)
    for attr in attributes:
        key_id = int(attr["keyId"])  # type: ignore[call-overload]
        name = str(attr.get("keyName") or "")
        raw = str(attr.get("valueName") or "")
        candidates = key_map.get(key_id)
        if candidates is None:
            result.outcomes.append(Outcome(key_id, name, raw, UNMAPPED))
            continue
        row = _pick(candidates, category_path)
        if row is None:
            result.outcomes.append(Outcome(key_id, name, raw, OUT_OF_SCOPE))
            continue
        if row.state == "inceleme" or row.key is None:
            result.outcomes.append(Outcome(key_id, name, raw, UNDECIDED))
            continue
        spec = vocab[row.key]
        parsed = parse_value(spec.key, spec.type, spec.unit, spec.bare_ok, raw)
        if isinstance(parsed, Failure):
            result.outcomes.append(Outcome(key_id, name, raw, parsed.reason, row.key))
            continue
        writable = row.state == "onayli" or assume_proposed
        status = OK if writable else PROPOSED
        result.outcomes.append(Outcome(key_id, name, raw, status, row.key))
        if writable:
            item = Normalized(row.key, parsed, key_id, name, raw, row.state)
            pending.append((row.order, item, len(result.outcomes) - 1))
    # Ayni kanonik anahtar: dosya sirasi (oncelik) kazanir; farkli deger CELISKI olarak raporlanir.
    chosen: dict[str, Normalized] = {}
    for _order, item, index in sorted(pending, key=lambda p: p[0]):
        current = chosen.get(item.key)
        if current is None:
            chosen[item.key] = item
            continue
        if current.value == item.value:
            status = DUPLICATE
        elif _overlaps(current.value, item.value):
            status = CONSISTENT
        else:
            status = CONFLICT
        result.outcomes[index] = Outcome(
            item.source_key_id, item.source_key_name, item.source_value, status, item.key
        )
    result.rows = list(chosen.values())
    return result
