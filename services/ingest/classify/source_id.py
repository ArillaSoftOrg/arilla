"""Dogrulanmis kaynak kategori kimligi -> ManiCepte kategorisi (karar 0288, 0289).

SAF cozumleyici + kucuk yukleyici.

Trendyol urun sayfasindaki `categoryTree` kimlikleri `source_product_snapshot.category_external_id`
olarak saklanir (karar 0286) ve `external_category` (3.867 dugum) ile birebir eslesir; her
dugumun `external_category_map` satiri (karar 0153) bir ManiCepte kategorisini gosterir. Bu modul,
metinsel kategori tahmini yerine bu DOGRULANMIS kimligi kanit olarak kullanir. Yeni karar verici
DEGILDIR: yazma yolu mevcut `parent_apply` isidir (yalniz kategorisiz urune yazar, mevcut degeri
ezmez, kendi kural surumu ve izi vardir, geri alinir). V5 ile RAKIP degil TAMAMLAYICIDIR: V5
metinden, bu modul kaynaktan kanit uretir; ikisi `relate` ile (ayni, daha genel, daha ozel,
celiskili, belirsiz) karsilastirilir.

Uc ayri bilgi AYRI kalir: (1) kaynak kategori kimligi (snapshot `category_external_id`),
(2) ManiCepte kategorisi (`product.category_id`), (3) ayrintili urun turu (kaynak kimligi ve
.detail` izi; ManiCepte dugumu daha genel olsa bile Trendyol yapragi kaybolmaz). Koken:
`source_id_<kaynak kimligi>_m<esleme surumu>_<leaf|ancestor|equivalent>` (kaynak Trendyol; kural
surumu 51 ayrimi yapar; `detail` kisiti [a-z0-9_] ile 2-60 karakter).

Kullanilabilir dugum (yalniz buraya yazilir), yapraktan koke dogru ilk bulunan:
- etkin bir `classifier_scope` (mode `apply`) altindaki, Trendyol'dan OLUSTURULMUS dugum (0154);
- mevcut 158 dugumden biri (`external_category_map.note = 'exact_name'`);
- `data/trendyol_equivalence.tsv` satiri (karar 0289): Trendyol dugumunun MEVCUT bir ManiCepte
  dugumune esdegeri; yalniz `state = onayli` satirlar yazilir, `oneri` INSAN ONAYI bekler,
  `inceleme` karar yoktur ve ust dugumlere sizmaz. Cinsiyet duyarlidir (kadin/erkek/cocuk;
  unisex ve bilinmeyen icin karar verilmez).
Kapali (kapsamsiz) olusturulmus dugumlere HICBIR urun yazilmaz (karar 0153 §5). Yaprak
kullanilamazsa en derin KULLANILABILIR ata secilir (en az derinlik 2: tek basina kok kategori
bilgi tasimaz).
"""

from __future__ import annotations

import csv
from collections.abc import Collection
from dataclasses import dataclass
from pathlib import Path

import psycopg

from classify.categories import is_within
from classify.text import fold

SOURCE = "trendyol"
#: `parent_apply` ile ayni kontrol noktasi/denetim mekanizmasi; ayri kural surumu ve iz.
SOURCE_ID_RULE_VERSION = 51
SOURCE_ID_DETAIL = "source_id"
#: Esleme surumu = `trendyol_equivalence.tsv` basligindaki `map_version` (testle esit tutulur).
#: 1: yalniz kimlik/ata (0288). 2: esdeger tablosu ve cinsiyet duyarliligi (0289).
MAP_VERSION = 2
EQUIVALENCE_FILE = Path(__file__).parent / "data" / "trendyol_equivalence.tsv"
LEAF_CONFIDENCE = 95
ANCESTOR_CONFIDENCE = 80
EQUIVALENT_CONFIDENCE = {"same": 90, "broader": 80, "branch": 80, "ambiguous": 60}
MIN_ANCESTOR_DEPTH = 2

#: Cozum nedenleri: yazilabilir olanlar `WRITABLE`, digerleri sayilir ve YAZILMAZ.
LEAF = "leaf"
ANCESTOR = "ancestor"
EQUIVALENT = "equivalent"  # onayli esdeger tablosu satiri
NO_SOURCE_ID = "no_source_id"  # snapshot yok / liste karti: kimlik dogrulanamadi
UNMAPPED = "unmapped"  # kimlik agacta yok, supheli/emekli ya da esleme onayli degil
CLOSED = "closed"  # esleme var ama kullanilabilir dugum yok (kapsam kapali)
ROOT_ONLY = "root_only"  # yalniz kok kullanilabilir: bilgi tasimaz
PROPOSED = "proposed"  # esdeger onerisi var ama INSAN ONAYI bekliyor (yazilmaz)
UNDECIDED = "undecided"  # esdeger tablosunda karar verilmemis (inceleme) ya da cinsiyet belirsiz
WRITABLE = frozenset({LEAF, ANCESTOR, EQUIVALENT})

RELATIONS = frozenset({"same", "broader", "branch", "ambiguous"})
STATES = frozenset({"onayli", "oneri", "inceleme"})

#: Cinsiyet / hedef kitle (esdeger tablosundaki sutunlarla eslesir).
FEMALE, MALE, UNISEX, CHILD, UNKNOWN = "female", "male", "unisex", "child", "unknown"


def audience(gender_label: str | None, web_gender_label: str | None) -> str:
    """Trendyol `gender` ve `webGender` adlarindan hedef kitle (karar 0289).

    `gender`: Kadin | Erkek | Unisex; cinsiyetsiz urunde adi BOS gelir (kimlik tek basina
    guvenilmez: telefon/laptopta `{id: 1, name: ""}`). `webGender` yalnizca vitrin bolumudur:
    "Cocuk" yas grubunu belirler (kiz/erkek cocukta `gender` Kadin/Erkek kalir); unisex urunun
    `webGender`i Kadin olabilir, bu yuzden Cocuk disinda KULLANILMAZ. Tanimsiz ya da yeni deger
    bilinmeyen sayilir (guvenli).
    """
    if fold(web_gender_label or "") == "cocuk":
        return CHILD
    return {"kadin": FEMALE, "erkek": MALE, "unisex": UNISEX}.get(fold(gender_label or ""), UNKNOWN)


@dataclass(frozen=True)
class Equivalence:
    ext_id: int
    path: str
    relation: str
    state: str
    target: str | None
    female: str | None
    male: str | None
    child: str | None
    note: str

    def pick(self, who: str) -> str | None:
        """Hedef kitleye gore hedef yol; kitle satirda yoksa genel `target` (o da yoksa None)."""
        if who == FEMALE and self.female:
            return self.female
        if who == MALE and self.male:
            return self.male
        if who == CHILD and self.child:
            return self.child
        # Cinsiyet duyarli satirda (`target` bos) unisex/bilinmeyen icin karar verilmez.
        return self.target


def load_equivalences(path: Path = EQUIVALENCE_FILE) -> dict[int, Equivalence]:
    """`trendyol_equivalence.tsv` -> {Trendyol kimligi: satir}; bicim hatasi acikca patlar."""
    lines = [ln for ln in path.read_text(encoding="utf-8").splitlines() if ln.strip()]
    version = next((int(ln.split("map_version=")[1]) for ln in lines if "map_version=" in ln), None)
    if version != MAP_VERSION:
        raise ValueError(f"esdeger tablosu surumu {version} != MAP_VERSION {MAP_VERSION}")
    body = [ln for ln in lines if not ln.startswith("#")]
    out: dict[int, Equivalence] = {}
    for row in csv.DictReader(body, delimiter="\t"):
        ext = int(row["ext_id"])
        if ext in out:
            raise ValueError(f"esdeger tablosunda yinelenen kimlik: {ext}")
        if row["relation"] not in RELATIONS or row["state"] not in STATES:
            raise ValueError(f"gecersiz relation/state: {ext}")
        targets = [row["target"] or None, row["target_female"] or None]
        targets += [row["target_male"] or None, row["target_child"] or None]
        if row["state"] != "inceleme" and not any(targets):
            raise ValueError(f"hedefsiz {row['state']} satiri: {ext}")
        out[ext] = Equivalence(
            ext, row["trendyol_path"], row["relation"], row["state"], *targets, row["note"]
        )
    return out


@dataclass(frozen=True)
class Resolution:
    reason: str
    path: str | None = None
    ext_id: int | None = None
    node_ext_id: int | None = None
    confidence: int = 0
    #: `equivalent`/`proposed` icin esdeger satirinin iliskisi ve durumu (rapor/onay listesi).
    relation: str | None = None
    state: str | None = None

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
        equivalences: dict[int, Equivalence] | None = None,
    ) -> None:
        self._nodes = nodes
        self._mapped = mapped
        self._path_by_id = path_by_id
        self._paths = frozenset(path_by_id.values())
        self._scopes = tuple(scopes)
        self._equivalences = equivalences if equivalences is not None else {}

    @classmethod
    def load(
        cls,
        conn: psycopg.Connection,
        scopes: Collection[str],
        equivalences: dict[int, Equivalence] | None = None,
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
        eq = load_equivalences() if equivalences is None else equivalences
        return cls(nodes, mapped, path_by_id, scopes, eq)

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

    def resolve(
        self,
        ext_id: int | None,
        *,
        gender: str | None = None,
        web_gender: str | None = None,
        include_proposed: bool = False,
    ) -> Resolution:
        """`include_proposed`: YALNIZ raporlama/simulasyon; `oneri` satirlari "onaylanirsa" sayilir
        (hicbir zaman yazma yolunda kullanilmaz)."""
        if ext_id is None:
            return Resolution(NO_SOURCE_ID)
        node = self._nodes.get(ext_id)
        own = self._mapped.get(ext_id)
        if node is None or not node.valid or own is None or own.status != "confirmed":
            return Resolution(UNMAPPED, ext_id=ext_id)
        who = audience(gender, web_gender)
        saw_root = False
        proposed: Resolution | None = None
        for node_id in reversed(node.path_ids):
            path = self._usable(node_id)
            eq = self._equivalences.get(node_id)
            # Kapsami acik olusturulmus dugum (insan karari) esdeger tablosundan once gelir.
            if path is not None:
                if node_id == ext_id:
                    return Resolution(LEAF, path, ext_id, node_id, LEAF_CONFIDENCE)
                if path.count("/") + 1 < MIN_ANCESTOR_DEPTH:
                    saw_root = True
                else:
                    return Resolution(ANCESTOR, path, ext_id, node_id, ANCESTOR_CONFIDENCE)
            if eq is None:
                continue
            target = eq.pick(who)
            if eq.state == "inceleme" or target is None or target not in self._paths:
                # Karar verilmemis/cinsiyet belirsiz: ust dugumlere SIZMAZ (sessiz ezme olmaz).
                return Resolution(UNDECIDED, None, ext_id, node_id, 0, eq.relation, eq.state)
            if target.count("/") + 1 < MIN_ANCESTOR_DEPTH:
                saw_root = True
                continue
            conf = EQUIVALENT_CONFIDENCE[eq.relation]
            if proposed is not None and not include_proposed:
                # Daha yakin (ozel) onaysiz satir var: onayli UST satir onun yerine yazilamaz.
                return proposed
            if eq.state == "onayli" or include_proposed:
                return Resolution(EQUIVALENT, target, ext_id, node_id, conf, eq.relation, eq.state)
            proposed = proposed or Resolution(
                PROPOSED, target, ext_id, node_id, conf, eq.relation, eq.state
            )
        if proposed is not None:
            return proposed
        return Resolution(ROOT_ONLY if saw_root else CLOSED, ext_id=ext_id)

    def relate(self, existing_path: str | None, resolution: Resolution) -> str:
        """Urunde ZATEN olan (V5/insan/besleme) kategori ile kaynak kanitinin iliskisi (karar 0289).

        Yalniz raporlama; hicbir sey yazilmaz. Iki kanit rakip degil tamamlayicidir:
        `same` (ayni) | `v5_broader` (mevcut daha genel; kanit inceltme adayi) | `v5_narrower`
        (mevcut daha ozel; KAYBEDILMEZ) | `conflict` (ayri dallar) | `ambiguous` (esdeger belirsiz
        ya da onay bekliyor) | `none` (kiyaslanamaz).
        """
        if existing_path is None or resolution.path is None:
            return "none"
        if existing_path == resolution.path:
            return "same"
        related = is_within(existing_path, resolution.path) or is_within(
            resolution.path, existing_path
        )
        # Belirsiz esdeger ya da onaysiz oneri: ayri dallar "celiski" degil "belirsiz" sayilir.
        if not related and (resolution.relation == "ambiguous" or resolution.reason == PROPOSED):
            return "ambiguous"
        if is_within(resolution.path, existing_path):
            return "v5_broader"
        if is_within(existing_path, resolution.path):
            return "v5_narrower"
        return "conflict"
