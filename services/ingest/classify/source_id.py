"""Dogrulanmis kaynak kategori kimligi -> ManiCepte kategorisi (karar 0287).

SAF cozumleyici + kucuk yukleyici.

Trendyol urun sayfasindaki `categoryTree` kimlikleri `source_product_snapshot.category_external_id`
olarak saklanir (karar 0286) ve `external_category` (3.867 dugum) ile birebir eslesir; her
dugumun `external_category_map` satiri (karar 0153) bir ManiCepte kategorisini gosterir. Bu modul,
metinsel kategori tahmini yerine bu DOGRULANMIS kimligi kanit olarak kullanir. Yeni karar verici
DEGILDIR: yazma yolu mevcut `parent_apply` isidir (yalniz kategorisiz urune yazar, mevcut degeri
ezmez, kendi kural surumu ve izi vardir, geri alinir).

Kaynak kategori ile ManiCepte kategorisi AYRI kalir: kaynak kimligi snapshot ve esleme
tablolarinda durur; urune yalniz `category_id` yazilir, koken `product_classification.detail`te:
`source_id_<kaynak kimligi>_m<esleme surumu>_<leaf|ancestor>` (kaynak Trendyol; kural
surumu 51 ayrimi yapar; `detail` kisiti [a-z0-9_] ile 2-60 karakter).

Kullanilabilir dugum (yalniz buraya yazilir):
- mevcut 158 dugumden biri (`external_category_map.note = 'exact_name'`) ya da
- etkin bir `classifier_scope` (mode `apply`) altindaki, Trendyol'dan OLUSTURULMUS dugum (0154).
Kapali (kapsamsiz) olusturulmus dugumlere HICBIR urun yazilmaz (karar 0153 §5). Yaprak
kullanilamazsa en derin KULLANILABILIR ata secilir (en az derinlik 2: tek basina kok kategori
bilgi tasimaz).
"""

from __future__ import annotations

from collections.abc import Collection
from dataclasses import dataclass

import psycopg

from classify.categories import is_within

SOURCE = "trendyol"
#: `parent_apply` ile ayni kontrol noktasi/denetim mekanizmasi; ayri kural surumu ve iz.
SOURCE_ID_RULE_VERSION = 51
SOURCE_ID_DETAIL = "source_id"
#: Esleme surumu: `external_category_map` icerigi (migration 0102) degisirse artar.
MAP_VERSION = 1
LEAF_CONFIDENCE = 95
ANCESTOR_CONFIDENCE = 80
MIN_ANCESTOR_DEPTH = 2

#: Cozum nedenleri: yazilabilir olanlar `WRITABLE`, digerleri sayilir ve YAZILMAZ.
LEAF = "leaf"
ANCESTOR = "ancestor"
NO_SOURCE_ID = "no_source_id"  # snapshot yok / liste karti: kimlik dogrulanamadi
UNMAPPED = "unmapped"  # kimlik agacta yok, supheli/emekli ya da esleme onayli degil
CLOSED = "closed"  # esleme var ama kullanilabilir dugum yok (kapsam kapali)
ROOT_ONLY = "root_only"  # yalniz kok kullanilabilir: bilgi tasimaz
WRITABLE = frozenset({LEAF, ANCESTOR})


@dataclass(frozen=True)
class Resolution:
    reason: str
    path: str | None = None
    ext_id: int | None = None
    node_ext_id: int | None = None
    confidence: int = 0

    @property
    def writable(self) -> bool:
        return self.reason in WRITABLE and self.path is not None

    def detail(self) -> str:
        return f"{SOURCE_ID_DETAIL}_{self.ext_id}_m{MAP_VERSION}_{self.reason}"


@dataclass(frozen=True)
class _Node:
    path_ids: tuple[int, ...]
    valid: bool


@dataclass(frozen=True)
class _Mapped:
    category_id: int
    status: str
    note: str | None


class SourceIdIndex:
    """Kosu basina bir kez okunan kucuk tablolar (~4 bin satir): agac, esleme, kategori yollari."""

    def __init__(
        self,
        nodes: dict[int, _Node],
        mapped: dict[int, _Mapped],
        path_by_id: dict[int, str],
        scopes: Collection[str] = (),
    ) -> None:
        self._nodes = nodes
        self._mapped = mapped
        self._path_by_id = path_by_id
        self._scopes = tuple(scopes)

    @classmethod
    def load(
        cls,
        conn: psycopg.Connection,
        scopes: Collection[str],
    ) -> SourceIdIndex:
        with conn.cursor() as cur:
            cur.execute(
                """SELECT e.external_id, e.path_ids, e.quality, e.retired_at, e.hierarchy_status,
                          m.category_id, m.status, m.note
                     FROM external_category e
                     LEFT JOIN external_category_map m
                            ON m.source = e.source AND m.external_id = e.external_id
                    WHERE e.source = %s""",
                (SOURCE,),
            )
            nodes: dict[int, _Node] = {}
            mapped: dict[int, _Mapped] = {}
            for ext, path_ids, quality, retired, hierarchy, cid, status, note in cur.fetchall():
                valid = (
                    quality == "valid"
                    and retired is None
                    and hierarchy == "verified"
                    and path_ids is not None
                )
                nodes[int(ext)] = _Node(tuple(int(i) for i in (path_ids or ())), valid)
                if cid is not None:
                    mapped[int(ext)] = _Mapped(int(cid), str(status), note)
            cur.execute("SELECT id, path FROM category")
            path_by_id = {int(i): str(p) for i, p in cur.fetchall()}
        conn.rollback()
        return cls(nodes, mapped, path_by_id, scopes)

    def _usable(self, ext_id: int) -> str | None:
        """Dugumun ManiCepte yolu, KULLANILABILIRSE (aksi halde None)."""
        entry = self._mapped.get(ext_id)
        if entry is None or entry.status != "confirmed":
            return None
        path = self._path_by_id.get(entry.category_id)
        if path is None:
            return None
        if entry.note == "exact_name" or any(is_within(path, s) for s in self._scopes):
            return path
        return None

    def resolve(self, ext_id: int | None) -> Resolution:
        if ext_id is None:
            return Resolution(NO_SOURCE_ID)
        node = self._nodes.get(ext_id)
        own = self._mapped.get(ext_id)
        if node is None or not node.valid or own is None or own.status != "confirmed":
            return Resolution(UNMAPPED, ext_id=ext_id)
        saw_root = False
        for node_id in reversed(node.path_ids):
            path = self._usable(node_id)
            if path is None:
                continue
            if node_id == ext_id:
                return Resolution(LEAF, path, ext_id, node_id, LEAF_CONFIDENCE)
            if path.count("/") + 1 < MIN_ANCESTOR_DEPTH:
                saw_root = True
                continue
            return Resolution(ANCESTOR, path, ext_id, node_id, ANCESTOR_CONFIDENCE)
        return Resolution(ROOT_ONLY if saw_root else CLOSED, ext_id=ext_id)

    def agrees(self, existing_path: str | None, resolution: Resolution) -> str:
        """Urunde ZATEN olan kategori kanitla uyumlu mu? (yalniz raporlama; hicbir sey yazilmaz)

        `same` | `existing_deeper` (mevcut daha ozel, ayni dal) | `existing_coarser`
        (kanit daha ozel) | `differs` (ayri dallar) | `none` (kiyaslanamaz).
        """
        if existing_path is None or resolution.path is None:
            return "none"
        if existing_path == resolution.path:
            return "same"
        if is_within(existing_path, resolution.path):
            return "existing_deeper"
        if is_within(resolution.path, existing_path):
            return "existing_coarser"
        return "differs"
