"""Decision 0411: adult and sexual-health products are never listed.

The rules are the same data `packages/core/src/safety` reads (`adult_rules.json`, a test there keeps
the two copies identical). A matching product is `held` with reason `adult_content`: every listing,
search, sitemap and similarity query reads `published` only, and nothing is deleted.
"""

from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

import psycopg

HOLD_REASON = "adult_content"
_RULES = json.loads(Path(__file__).with_name("adult_rules.json").read_text(encoding="utf-8"))
_FOLD_FROM: str = _RULES["fold"]["from"]
_FOLD_TO: str = _RULES["fold"]["to"]
_FOLD = str.maketrans(_FOLD_FROM, _FOLD_TO)
_RESTRICTED = [
    (re.compile(r["include"]), re.compile(r["exclude"]) if "exclude" in r else None)
    for r in _RULES["restricted"]
]


#: A superset of every rule, matched on the raw title: folding millions of titles is what costs.
_STEMS = [
    "erot",
    "porn",
    "bdsm",
    "seks",
    "sex",
    "cinsel",
    "yetiskin",
    "adult",
    "dildo",
    "masturbat",
    "vajina",
    "penis",
    "anal",
    "vibrator",
    "klitoris",
    "prezervatif",
    "kondom",
    "condom",
    "durex",
    "kayganlastiric",
    "lubricant",
    "intim",
    "geciktirici",
    "fantezi",
    "babydoll",
    "jartiyer",
    "sisme",
] + ["baby.doll"]
_LETTERS = {
    "c": "[cçCÇ]",
    "g": "[gğGĞ]",
    "i": "[iıİI]",
    "o": "[oöOÖ]",
    "s": "[sşSŞ]",
    "u": "[uüUÜ]",
}
PREFILTER = "|".join("".join(_LETTERS.get(c, c) for c in stem) for stem in _STEMS)


def fold(text: str) -> str:
    plain = unicodedata.normalize("NFC", text).translate(_FOLD).lower()
    return f" {re.sub(r'[^a-z0-9]+', ' ', plain).strip()} "


def is_restricted_title(title: str | None) -> bool:
    if not title:
        return False
    folded = fold(title)
    return any(
        include.search(folded) and not (exclude and exclude.search(folded))
        for include, exclude in _RESTRICTED
    )


def restricted_sql(column: str) -> str:
    """SQL predicate for `column`, with the same folding; needs `sql_params()`."""
    folded = (
        f"(' ' || btrim(regexp_replace(lower(translate({column}, %(adult_from)s, %(adult_to)s)),"
        " '[^a-z0-9]+', ' ', 'g')) || ' ')"
    )
    # The combined expression rejects almost every title before the rules are walked one by one.
    return (
        f"({column} ~* %(adult_prefilter)s AND {folded} ~ %(adult_any)s AND EXISTS ("
        "SELECT 1 FROM unnest(%(adult_include)s::text[], %(adult_exclude)s::text[]) AS r(inc, exc)"
        f" WHERE {folded} ~ r.inc AND (r.exc IS NULL OR {folded} !~ r.exc)))"
    )


def sql_params() -> dict[str, object]:
    return {
        "adult_prefilter": PREFILTER,
        "adult_from": _FOLD_FROM,
        "adult_to": _FOLD_TO,
        "adult_any": "|".join(r["include"] for r in _RULES["restricted"]),
        "adult_include": [r["include"] for r in _RULES["restricted"]],
        "adult_exclude": [r.get("exclude") for r in _RULES["restricted"]],
    }


_PICK = f"""
WITH batch AS (
    SELECT id, title FROM product
     WHERE id > %(after)s AND publication_state = 'published'
     ORDER BY id LIMIT %(limit)s
)
SELECT (SELECT max(id) FROM batch), (SELECT count(*) FROM batch),
       array_agg(b.id ORDER BY b.id), array_agg(b.title ORDER BY b.id)
  FROM batch b WHERE {restricted_sql("b.title")}
"""

_HOLD = """
UPDATE product SET publication_state = 'held', hold_reason = %(reason)s, updated_at = now()
 WHERE id = ANY(%(ids)s) AND publication_state = 'published'
"""

# `published_at` survives a hold, so only products that were live come back.
_RELEASE = """
UPDATE product SET publication_state = 'published', hold_reason = NULL, updated_at = now()
 WHERE publication_state = 'held' AND hold_reason = %(reason)s AND published_at IS NOT NULL
"""


@dataclass
class HoldCounts:
    scanned: int = 0
    matched: int = 0
    held: int = 0
    samples: list[str] = field(default_factory=list)


def hold_published(
    conn: psycopg.Connection, *, apply: bool, batch_size: int = 20_000, sample: int = 100
) -> HoldCounts:
    """Keyset scan of published products. Without `apply` it only counts and samples."""
    totals = HoldCounts()
    after = 0
    params = sql_params()
    while True:
        with conn.cursor() as cur:
            cur.execute(_PICK, {**params, "after": after, "limit": batch_size})
            row = cur.fetchone()
            assert row is not None
            last_id, scanned, ids, titles = row
            if not scanned:
                break
            totals.scanned += int(scanned)
            if ids:
                totals.matched += len(ids)
                totals.samples.extend(titles[: max(0, sample - len(totals.samples))])
                if apply:
                    cur.execute(_HOLD, {"ids": ids, "reason": HOLD_REASON})
                    totals.held += cur.rowcount
        conn.commit()
        after = int(last_id)
    conn.commit()
    return totals


def release(conn: psycopg.Connection) -> int:
    with conn.cursor() as cur:
        cur.execute(_RELEASE, {"reason": HOLD_REASON})
        released = cur.rowcount
    conn.commit()
    return released
