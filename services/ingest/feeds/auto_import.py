"""Toplama kosusu otomatik aktarimi (karar 0228): kapanan kosu -> katalog -> vektor.

    python -m feeds auto-import --dry-run    # YALNIZ OKUR: ne yapilacagini yazar
    python -m feeds auto-import              # zamanlayicinin calistirdigi

Yonetim panelinde (yonetici tarayicisi) kapanan Hepsiburada / Trendyol kosusunun kayitlari
`catalog_intake_record`'da `merged_at IS NULL` bekler. TypeScript Python'u cagirmaz; kanal
veritabanidir (CLAUDE.md mimari siniri). Zamanlayici birkac dakikada bir bu durumu okur.

Sira (her adim MEVCUT komuttur, kendi `job_run` kaydi, kilidi ve frenleriyle alt surec olarak
calisir; bu modul yalniz sirayi ve "yarim kalan" durumu tutar):

1. `feeds collect-merge --run N`: kayit -> teklif (idempotent; fiyat sicramasi incelemeye ayrilir).
2. Birlesen her magaza icin `catalog_build identity` (barkod) ve `catalog_build auto` (build ->
   kategori -> kapi -> yayin; TRY, yurt disi yok, kaynagin tazelik siniri).
3. Yayindaki ve vektoru olmayan urunler icin `enrich.products` (kendi BGE-M3 servisimiz,
   ucretsiz; kanarya kapisi, `api_usage`). Yeni satirlar kismi HNSW indeksine girer.

Yayin adimi baska is yuzunden atlanir ya da durursa (kilit, WAL, disk) magaza `publish_pending`
olarak bu isin `job_run.detail`'ine yazilir ve sonraki tur yeniden dener. Vektor eksigi her tur
veritabanindan yeniden hesaplanir (durum tutmaz).
"""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import psycopg

#: Otomatik aktarilan kaynaklar (collection_run.source = merchant.slug).
DEFAULT_SOURCES = (
    "hepsiburada",
    "trendyol",
    "n11",
    "pttavm",
    "pazarama",
    "gratis",
    "rossmann",
    # Sunucu toplayicisi (karar 0389).
    "koton",
    "beymen",
    "dermoeczanem",
    "damattween",
    "king",
    "fakir",
)
#: Yayin sonrasi kategori/marka yazilan kaynaklar (karar 0243: insan etiketi kapisinin
#: istisnasi YALNIZ bu kaynaklar icin; digerleri buraya ayri onayla eklenir).
DEFAULT_CLASSIFY_SOURCES = ("hepsiburada", "trendyol", "n11", "pttavm")
#: Tur basina siniflandirma sure siniri; kalan urunler kontrol noktasindan surer.
CLASSIFY_MAX_SECONDS = 600
#: Urun metin vektoru modeli (kayit defteri kimligi; anlamsal aramanin etkin indeksi).
DEFAULT_EMBED_MODEL = "bge-m3-5617a9f6"
#: Tur basina vektoru uretilecek en fazla urun (paylasilan sorgu servisini yormamak icin).
DEFAULT_EMBED_LIMIT = 5_000
#: Paylasilan servise giden parti boyu. 16 metin ~2,3 sn olculdu (30 Kas, uretim); canli sorgu
#: embedding siniri 1,5 sn oldugundan parti ~0,6 sn tutulur (canli sorgu kuyrukta beklemesin).
DEFAULT_EMBED_BATCH = 4
#: Tur basina en fazla birlestirilecek kosu.
DEFAULT_MAX_RUNS = 20
DEFAULT_PUBLISH_LIMIT = 50_000
DEFAULT_AUTO_MAX_SECONDS = 3_000.0

#: `catalog_build auto` cikislari: 3 = WAL geri basinci, 4 = baska is / kilit (atlandi).
AUTO_RETRY_CODES = frozenset({3, 4})

PENDING_MERGE_SQL = """
SELECT r.id, r.source
  FROM collection_run r
 WHERE r.status = 'completed'
   AND r.source = ANY(%(sources)s)
   AND EXISTS (SELECT 1 FROM catalog_intake_record c
                WHERE c.run_id = r.id AND c.merged_at IS NULL)
 ORDER BY r.id
 LIMIT %(limit)s
"""

#: `job_run.detail` yalniz duz deger tutar (`db.job_run.bounded_detail` listeyi ATAR): magaza
#: listeleri virgullu metindir. Ilk uretim turu (30 Kas) liste yazdi ve bekleyen yayin kayboldu.
LAST_STATE_SQL = """
SELECT detail ->> 'publish_pending',
       detail ->> 'embed_failed',
       detail ->> 'embed_backoff',
       finished_at > now() - make_interval(mins => %(backoff_minutes)s)
  FROM job_run
 WHERE job = 'collection_import' AND status <> 'running'
 ORDER BY started_at DESC
 LIMIT 1
"""

#: Vektor adimi basarisiz olan magaza bu kadar dakika denenmez (servis cokukken her turda
#: alarm uretmemek icin); sure dolunca yeniden denenir.
EMBED_BACKOFF_MINUTES = 30

#: Magaza kimligi skaler alt sorguyla: `JOIN merchant ... slug` biciminde planlayici 14 M satirlik
#: `product`u sirali tariyordu (uretimde EXPLAIN; eksik vektor kalmayinca tum tablo).
MISSING_VECTORS_SQL = """
SELECT p.id
  FROM product p
 WHERE p.source_merchant_id = (SELECT id FROM merchant WHERE slug = %(merchant)s)
   AND p.publication_state = 'published'
   AND p.offer_count > 0
   AND NOT EXISTS (SELECT 1 FROM product_text_embedding_d1024 e
                    WHERE e.product_id = p.id AND e.model_version = %(model)s)
 ORDER BY p.id
 LIMIT %(limit)s
"""


def join(values: Any) -> str:
    return ",".join(str(v) for v in values)


def split(value: Any) -> list[str]:
    return (
        [part.strip() for part in value.split(",") if part.strip()]
        if isinstance(value, str)
        else []
    )


@dataclass(frozen=True)
class Options:
    sources: tuple[str, ...] = DEFAULT_SOURCES
    max_runs: int = DEFAULT_MAX_RUNS
    publish_limit: int = DEFAULT_PUBLISH_LIMIT
    auto_max_seconds: float = DEFAULT_AUTO_MAX_SECONDS
    embed_model: str | None = DEFAULT_EMBED_MODEL
    embed_limit: int = DEFAULT_EMBED_LIMIT
    embed_batch: int = DEFAULT_EMBED_BATCH
    dry_run: bool = False
    classify_sources: tuple[str, ...] = DEFAULT_CLASSIFY_SOURCES


@dataclass
class ImportResult:
    merged: list[int] = field(default_factory=list)
    merge_failed: list[int] = field(default_factory=list)
    published: list[str] = field(default_factory=list)
    classify_failed: list[str] = field(default_factory=list)
    publish_pending: list[str] = field(default_factory=list)
    publish_failed: list[str] = field(default_factory=list)
    embedded: dict[str, int] = field(default_factory=dict)
    embed_failed: list[str] = field(default_factory=list)
    #: Geri cekilmede atlanan magazalar (onceki turun hatasi suruyor).
    embed_backoff: list[str] = field(default_factory=list)
    planned: list[str] = field(default_factory=list)

    @property
    def idle(self) -> bool:
        return not (
            self.merged
            or self.merge_failed
            or self.published
            or self.publish_pending
            or self.publish_failed
            or self.embedded
            or self.embed_failed
        )

    @property
    def status(self) -> str:
        failed = self.merge_failed or self.publish_failed or self.embed_failed
        if failed or self.classify_failed:
            return "partial"
        return "success"

    def detail(self) -> dict[str, Any]:
        """`job_run.detail`: yalniz duz degerler (liste/sozluk `bounded_detail`'de atilir).
        Listeler virgullu metin; kimlik listeleri kirpilir (4 KB siniri)."""
        return {
            "merged": join(self.merged[:50]),
            "merge_failed": join(self.merge_failed[:50]),
            "published": join(self.published),
            "publish_pending": join(self.publish_pending),
            "publish_failed": join(self.publish_failed),
            "classify_failed": join(self.classify_failed),
            "embedded": join(f"{m}:{n}" for m, n in self.embedded.items()),
            "embedded_total": sum(self.embedded.values()),
            "embed_failed": join(self.embed_failed),
            "embed_backoff": join(self.embed_backoff),
        }

    @property
    def exit_code(self) -> int:
        # Birlestirme / yayin hatasi alarm uretir (OnFailure). Vektor hatasi uretmez: anlamsal
        # arama metin aramasina duser, is `partial` kalir ve geri cekilmeyle yeniden denenir.
        return 1 if (self.merge_failed or self.publish_failed) else 0


#: Alt surec calistirici: arguman listesi -> cikis kodu. Testte sahtesi verilir.
Runner = Callable[[Sequence[str]], int]


def subprocess_runner(args: Sequence[str]) -> int:
    """Ayni konteynerde `python -m ...`; cikti ayni gunluge akar."""
    completed = subprocess.run([sys.executable, "-m", *args], check=False)
    return completed.returncode


def pending_merges(
    conn: psycopg.Connection, sources: Sequence[str], limit: int
) -> list[tuple[int, str]]:
    with conn.cursor() as cur:
        cur.execute(PENDING_MERGE_SQL, {"sources": list(sources), "limit": limit})
        rows = [(int(r[0]), str(r[1])) for r in cur.fetchall()]
    conn.commit()
    return rows


@dataclass(frozen=True)
class CarriedState:
    publish_pending: list[str]
    #: Geri cekilme suresi dolmamis vektor hatalari.
    embed_blocked: list[str]


def carried_state(conn: psycopg.Connection, sources: Sequence[str]) -> CarriedState:
    """Onceki turun yarim kalan yayinlari ve suren vektor hatalari (yalniz izinli kaynaklar)."""
    with conn.cursor() as cur:
        cur.execute(LAST_STATE_SQL, {"backoff_minutes": EMBED_BACKOFF_MINUTES})
        row = cur.fetchone()
    conn.commit()

    def names(value: Any) -> list[str]:
        return [m for m in split(value) if m in sources]

    if row is None:
        return CarriedState([], [])
    recent = bool(row[3])
    # Geri cekilmedeki magaza da (onceki turda atlandiysa) sure dolana kadar bekler.
    blocked = names(row[1]) + names(row[2]) if recent else []
    return CarriedState(names(row[0]), list(dict.fromkeys(blocked)))


def missing_vectors(conn: psycopg.Connection, merchant: str, model: str, limit: int) -> list[int]:
    with conn.cursor() as cur:
        cur.execute(MISSING_VECTORS_SQL, {"merchant": merchant, "model": model, "limit": limit})
        ids = [int(r[0]) for r in cur.fetchall()]
    conn.commit()
    return ids


def merge_args(run_id: int) -> list[str]:
    return ["feeds", "collect-merge", "--run", str(run_id)]


def identity_args(merchant: str) -> list[str]:
    return ["catalog_build", "identity", "--merchant", merchant]


def auto_args(merchant: str, opts: Options) -> list[str]:
    # Yurt disi bayragi YOK: bu kaynaklar TRY'dir; tazelik kaynagin kendi siniridir (karar 0220).
    return [
        "catalog_build",
        "auto",
        "--merchant",
        merchant,
        "--confirm",
        "--publish-limit",
        str(opts.publish_limit),
        "--max-seconds",
        str(int(opts.auto_max_seconds)),
    ]


def classify_args(merchant: str) -> list[str]:
    # `--fill-empty-only`: dolu degeri (kendi yazdigi dahil) ASLA degistirmez/silmez; degisim ve
    # silme kullanici onayli `--owned-only` yoludur (karar 0243).
    return [
        "classify",
        "products",
        "--merchant",
        merchant,
        "--confirm",
        "--fill-empty-only",
        "--max-seconds",
        str(CLASSIFY_MAX_SECONDS),
    ]


def embed_args(ids_file: Path, opts: Options) -> list[str]:
    assert opts.embed_model is not None
    return [
        "enrich.products",
        "--model",
        opts.embed_model,
        "--execute",
        "--ids-file",
        str(ids_file),
        "--batch-size",
        str(opts.embed_batch),
    ]


def run_import(conn: psycopg.Connection, opts: Options, runner: Runner) -> ImportResult:
    result = ImportResult()
    sources = tuple(opts.sources)

    # 1. birlestirme
    carried = carried_state(conn, sources)
    to_publish: list[str] = list(carried.publish_pending)
    for run_id, source in pending_merges(conn, sources, opts.max_runs):
        if opts.dry_run:
            result.planned.append(" ".join(merge_args(run_id)))
            to_publish.append(source)
            continue
        if runner(merge_args(run_id)) == 0:
            result.merged.append(run_id)
            to_publish.append(source)
        else:
            result.merge_failed.append(run_id)

    # 2. kimlik + yayin (magaza basina bir kez, siralama kararli)
    for merchant in dict.fromkeys(to_publish):
        if opts.dry_run:
            result.planned += [
                " ".join(identity_args(merchant)),
                " ".join(auto_args(merchant, opts)),
            ]
            if merchant in opts.classify_sources:
                result.planned.append(" ".join(classify_args(merchant)))
            continue
        if runner(identity_args(merchant)) != 0:
            result.publish_failed.append(merchant)
            continue
        code = runner(auto_args(merchant, opts))
        if code == 0:
            result.published.append(merchant)
            # Hata alarm uretmez ve yayini geri almaz: kontrol noktasi durur, sonraki
            # birlestirmede kaldigi yerden surer.
            if merchant in opts.classify_sources and runner(classify_args(merchant)) != 0:
                result.classify_failed.append(merchant)
        elif code in AUTO_RETRY_CODES:
            result.publish_pending.append(merchant)  # sonraki tur yeniden dener
        else:
            # Hata alarm uretir ve yeniden DENENMEZ (her turda ayni hatayi tekrarlamamak icin);
            # sonraki birlestirme magazayi yeniden kuyruga alir ya da elle `auto` calistirilir.
            result.publish_failed.append(merchant)

    # 3. vektor (yayindaki, vektoru olmayan urunler; durum veritabanindan)
    if opts.embed_model:
        for merchant in sources:
            if merchant in carried.embed_blocked:
                result.embed_backoff.append(merchant)
                continue
            ids = missing_vectors(conn, merchant, opts.embed_model, opts.embed_limit)
            if not ids:
                continue
            if opts.dry_run:
                result.planned.append(f"enrich.products {merchant}: {len(ids)} urun")
                continue
            with tempfile.NamedTemporaryFile("w", suffix=".ids", delete=False) as handle:
                handle.write("\n".join(str(i) for i in ids) + "\n")
                path = Path(handle.name)
            try:
                if runner(embed_args(path, opts)) == 0:
                    result.embedded[merchant] = len(ids)
                else:
                    result.embed_failed.append(merchant)
            finally:
                path.unlink(missing_ok=True)
    return result


def options_from_env(dry_run: bool) -> Options:
    """Ortam: AUTO_IMPORT_SOURCES ("," ile), AUTO_IMPORT_EMBED_MODEL (bos = vektor kapali),
    AUTO_IMPORT_EMBED_LIMIT, AUTO_IMPORT_PUBLISH_LIMIT."""
    raw = os.environ.get("AUTO_IMPORT_SOURCES", "").strip()
    sources = tuple(s.strip() for s in raw.split(",") if s.strip()) if raw else DEFAULT_SOURCES
    model = os.environ.get("AUTO_IMPORT_EMBED_MODEL", DEFAULT_EMBED_MODEL).strip() or None

    def positive(name: str, default: int) -> int:
        try:
            value = int(os.environ.get(name, default))
        except ValueError:
            return default
        return value if value > 0 else default

    return Options(
        sources=sources,
        embed_model=model,
        embed_limit=positive("AUTO_IMPORT_EMBED_LIMIT", DEFAULT_EMBED_LIMIT),
        publish_limit=positive("AUTO_IMPORT_PUBLISH_LIMIT", DEFAULT_PUBLISH_LIMIT),
        dry_run=dry_run,
    )
