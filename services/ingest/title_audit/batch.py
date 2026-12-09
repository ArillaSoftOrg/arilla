"""Denetim toplu isi: denetlenmemis / eski surumle denetlenmis basliklari okutur ve yazar.

Idempotent (CLAUDE.md kural 7): satir `product_id` PK'li; ayni baslik ayni modelle ikinci kez
gonderilmez (`model_version` + `title_hash` esleserse aday degildir); yeniden kosu kaldigi yerden
surer. Model cagrisi toplu isten baska yerde yoktur (kural 1); her cagri `api_usage`'a yazilir (9).
"""

from __future__ import annotations

import hashlib
import logging
import os
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

import psycopg

from db import usage
from title_audit.gemini import ClassifyError, Judgement, TitleClassifier, Usage

logger = logging.getLogger(__name__)

OPERATION = "title_audit"
#: gemini-3.1-flash-lite liste fiyati (pricing.ts, 7 Eki): USD mikro / token.
INPUT_USD_MICROS_PER_TOKEN = Decimal("0.25")
OUTPUT_USD_MICROS_PER_TOKEN = Decimal("1.5")
DEFAULT_CHUNK = 40
MAX_CONSECUTIVE_ERRORS = 3

CANDIDATES_SQL = """
SELECT p.id, p.title
FROM product p
LEFT JOIN product_title_type t ON t.product_id = p.id
WHERE p.id > %(after)s
  AND p.publication_state = 'published'
  AND p.title ILIKE %(pattern)s ESCAPE '\\'
  AND (t.product_id IS NULL OR t.model_version <> %(mv)s OR t.title_hash <> md5(p.title))
ORDER BY p.id
LIMIT %(limit)s
"""

UPSERT_SQL = """
INSERT INTO product_title_type
    (product_id, product_type, product_role, type_confidence, model_version, title_hash)
VALUES (%(pid)s, %(type)s, %(role)s, %(conf)s, %(mv)s, %(hash)s)
ON CONFLICT (product_id) DO UPDATE SET
    product_type = EXCLUDED.product_type,
    product_role = EXCLUDED.product_role,
    type_confidence = EXCLUDED.type_confidence,
    model_version = EXCLUDED.model_version,
    title_hash = EXCLUDED.title_hash,
    classified_at = now()
"""

REPORT_SQL = """
SELECT count(*) AS total,
       count(*) FILTER (WHERE t.product_id IS NOT NULL
                        AND t.model_version = %(mv)s AND t.title_hash = md5(p.title)) AS done
FROM product p
LEFT JOIN product_title_type t ON t.product_id = p.id
WHERE p.publication_state = 'published' AND p.title ILIKE %(pattern)s ESCAPE '\\'
"""


def like_pattern(term: str) -> str:
    """`%terim%`; terimdeki LIKE ozel karakterleri kacirilir."""
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def title_hash(title: str) -> str:
    """SQL `md5(title)` ile ayni (UTF-8)."""
    return hashlib.md5(title.encode("utf-8")).hexdigest()  # noqa: S324 - guvenlik amaci yok


def cost_micros(u: Usage) -> int:
    """TRY mikro tahmini; `TITLE_AUDIT_TRY_PER_USD` yoksa 0 (fiyatlanmamis; units = token)."""
    raw = os.environ.get("TITLE_AUDIT_TRY_PER_USD", "").strip()
    try:
        rate = Decimal(raw) if raw else Decimal(0)
    except InvalidOperation:
        rate = Decimal(0)
    if rate <= 0:
        return 0
    usd = (
        u.input_tokens * INPUT_USD_MICROS_PER_TOKEN + u.output_tokens * OUTPUT_USD_MICROS_PER_TOKEN
    )
    return int((usd * rate).to_integral_value(rounding="ROUND_CEILING"))


@dataclass
class RunStats:
    seen: int = 0
    written: int = 0
    skipped: int = 0
    calls: int = 0
    errors: int = 0
    tokens: int = 0
    stopped: str = "done"


def report(conn: psycopg.Connection, term: str, model_version: str) -> tuple[int, int]:
    """YALNIZCA OKUR. (toplam, denetlenmis)."""
    with conn.cursor() as cur:
        cur.execute("SET LOCAL statement_timeout = '120s'")
        cur.execute(REPORT_SQL, {"pattern": like_pattern(term), "mv": model_version})
        row = cur.fetchone()
    return (int(row[0]), int(row[1])) if row else (0, 0)


def run(
    conn: psycopg.Connection,
    classifier: TitleClassifier,
    term: str,
    *,
    limit: int,
    chunk: int = DEFAULT_CHUNK,
    after_id: int = 0,
    max_seconds: float | None = None,
    should_stop: Callable[[], bool] = lambda: False,
    clock: Callable[[], float] = time.monotonic,
) -> RunStats:
    stats = RunStats()
    started = clock()
    consecutive = 0
    cursor_id = after_id
    mv = classifier.model_version
    while stats.seen < limit:
        if should_stop():
            stats.stopped = "signal"
            break
        if max_seconds is not None and clock() - started >= max_seconds:
            stats.stopped = "max_seconds"
            break
        take = min(chunk, limit - stats.seen)
        with conn.cursor() as cur:
            cur.execute(
                CANDIDATES_SQL,
                {"after": cursor_id, "pattern": like_pattern(term), "mv": mv, "limit": take},
            )
            rows: Sequence[tuple[int, str]] = [(int(r[0]), str(r[1])) for r in cur.fetchall()]
        conn.commit()
        if not rows:
            break
        cursor_id = rows[-1][0]
        stats.seen += len(rows)
        try:
            judgements, u = classifier.classify(rows)
        except ClassifyError as exc:
            stats.errors += 1
            consecutive += 1
            logger.warning("title_audit cagri hatasi: %s", exc)
            if consecutive >= MAX_CONSECUTIVE_ERRORS:
                stats.stopped = "errors"
                break
            continue
        consecutive = 0
        stats.calls += 1
        stats.tokens += u.total_tokens
        _write(conn, rows, judgements, u, mv)
        stats.written += len(judgements)
        stats.skipped += len(rows) - len(judgements)
    return stats


def _write(
    conn: psycopg.Connection,
    rows: Sequence[tuple[int, str]],
    judgements: Sequence[Judgement],
    u: Usage,
    mv: str,
) -> None:
    hashes = {pid: title_hash(t) for pid, t in rows}
    with conn.cursor() as cur:
        for j in judgements:
            cur.execute(
                UPSERT_SQL,
                {
                    "pid": j.product_id,
                    "type": j.product_type,
                    "role": j.role,
                    "conf": j.confidence,
                    "mv": mv,
                    "hash": hashes[j.product_id],
                },
            )
    usage.record(
        conn,
        usage.ModelCall(
            operation=OPERATION,
            model_version=mv,
            units=u.total_tokens or (u.input_tokens + u.output_tokens),
            cost_micros=cost_micros(u),
        ),
    )
    conn.commit()
