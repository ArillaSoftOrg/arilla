"""Kanonik sozluk ve kaynak eslemesi yukleyicisi (karar 0293)."""

from __future__ import annotations

import csv
import re
from dataclasses import dataclass
from pathlib import Path

from attributes.values import UNITS, ascii_fold

DATA = Path(__file__).parent / "data"
VOCAB_VERSION = 1
MAP_VERSION = 1
NORMALIZER_VERSION = 1

TYPES = frozenset({"number", "enum", "boolean", "text", "list"})
STATES = frozenset({"onayli", "oneri", "inceleme"})
_KEY = re.compile(r"^[a-z][a-z0-9_]{1,59}$")


class VocabError(ValueError):
    pass


@dataclass(frozen=True)
class VocabKey:
    key: str
    label: str
    type: str
    unit: str | None
    bare_ok: bool


@dataclass(frozen=True)
class MapRow:
    key_id: int
    key_name: str
    scope: str  # kategori yolu oneki; bos = her kategori
    key: str | None  # kanonik anahtar; inceleme satirinda yok
    state: str
    note: str
    order: int  # dosya sirasi = oncelik

    def matches(self, category_path: str) -> bool:
        if not self.scope:
            return True
        path, scope = ascii_fold(category_path), ascii_fold(self.scope)
        return path == scope or path.startswith(scope + " > ")


def _rows(path: Path) -> list[list[str]]:
    with path.open(encoding="utf-8", newline="") as handle:
        return [
            r
            for r in csv.reader(handle, delimiter="\t")
            if r and not r[0].startswith("#") and r != [""]
        ]


def load_vocab(path: Path | None = None) -> dict[str, VocabKey]:
    rows = _rows(path or DATA / "attribute_vocab.tsv")
    vocab: dict[str, VocabKey] = {}
    for key, label, kind, unit, bare in rows[1:]:
        if not _KEY.match(key) or key in vocab:
            raise VocabError(f"gecersiz ya da yinelenen anahtar: {key}")
        if kind not in TYPES:
            raise VocabError(f"{key}: bilinmeyen tur {kind}")
        if kind == "number" and unit not in UNITS:
            raise VocabError(f"{key}: bilinmeyen birim {unit!r}")
        if kind != "number" and unit:
            raise VocabError(f"{key}: yalniz sayi anahtarinin birimi olur")
        vocab[key] = VocabKey(key, label, kind, unit or None, bare == "1")
    return vocab


def load_map(
    source: str = "trendyol", vocab: dict[str, VocabKey] | None = None
) -> dict[int, list[MapRow]]:
    """`key_id` -> en uzun kapsam once siralanmis satirlar."""
    vocab = vocab if vocab is not None else load_vocab()
    rows = _rows(DATA / f"{source}_attribute_map.tsv")
    mapping: dict[int, list[MapRow]] = {}
    seen: set[tuple[int, str]] = set()
    for order, (key_id, name, scope, key, state, note) in enumerate(rows[1:]):
        if state not in STATES:
            raise VocabError(f"{key_id}: bilinmeyen durum {state}")
        if (int(key_id), scope) in seen:
            raise VocabError(f"{key_id}: ayni kapsam iki kez: {scope!r}")
        seen.add((int(key_id), scope))
        if state == "inceleme":
            if key:
                raise VocabError(f"{key_id}: inceleme satirinda anahtar olmaz")
        elif key not in vocab:
            raise VocabError(f"{key_id}: sozlukte olmayan anahtar {key!r}")
        mapping.setdefault(int(key_id), []).append(
            MapRow(int(key_id), name, scope, key or None, state, note, order)
        )
    for candidates in mapping.values():
        candidates.sort(key=lambda r: -len(r.scope))
    return mapping
