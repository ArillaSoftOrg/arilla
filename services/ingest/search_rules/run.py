"""Veritabani adimlari (karar 0225): etkin kural seti, urun rolu yazimi, aday yazimi.

Python yalniz okur ve yazar; sema `packages/db`'nindir (0122). TypeScript ile ortak tek kanal
veritabanidir.

Urun rolu yazimi WAL dostu: yalniz rol > 0 satirlari tutulur; degismeyen satir yazilmaz
(`IS DISTINCT FROM`); ana urune donen urunun satiri silinir. Parti basina tek islem; kesilirse ayni
komut
`--after-id` ile kaldigi yerden surer.
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from typing import Any

import psycopg

from curate.text import fold
from search_rules.mine import MINER_VERSION, Candidate, TitleRow, mine_type
from search_rules.roles import RoleSet, product_role

_FOLD_SQL = "lower(translate(p.title, 'ıİIŞşÇçĞğÖöÜüÂâÎîÛû', 'iiissccggoouuaaiiuu'))"
ROLE_LOCK = "search_rules_product_role"


def load_active(conn: psycopg.Connection) -> tuple[int, dict[str, Any]] | None:
    """Etkin surum ve derlenmis icerik; yoksa None."""
    row = conn.execute(
        "SELECT version, compiled FROM search_rule_set WHERE state = 'active' LIMIT 1"
    ).fetchone()
    if row is None:
        return None
    compiled = row[1] if isinstance(row[1], dict) else json.loads(row[1])
    return int(row[0]), compiled


def try_lock(conn: psycopg.Connection, name: str) -> bool:
    row = conn.execute("SELECT pg_try_advisory_lock(hashtext(%s))", (name,)).fetchone()
    return bool(row and row[0])


def unlock(conn: psycopg.Connection, name: str) -> None:
    conn.execute("SELECT pg_advisory_unlock(hashtext(%s))", (name,))


@dataclass
class RoleStats:
    scanned: int = 0
    with_role: int = 0
    written: int = 0
    removed: int = 0
    batches: int = 0
    last_id: int = 0
    by_role: dict[int, int] = field(default_factory=dict)

    def as_detail(self) -> dict[str, int]:
        detail = {
            "scanned": self.scanned,
            "with_role": self.with_role,
            "written": self.written,
            "removed": self.removed,
            "batches": self.batches,
            "last_id": self.last_id,
        }
        for role, n in sorted(self.by_role.items()):
            detail[f"role_{role}"] = n
        return detail


def write_role_batch(
    conn: psycopg.Connection, roles: RoleSet, rows: Iterable[tuple[int, str]], stats: RoleStats
) -> None:
    """Bir partinin rollerini tek islemde yazar."""
    ids: list[int] = []
    role: list[int] = []
    host: list[str | None] = []
    cls: list[str] = []
    conf: list[int] = []
    main_ids: list[int] = []
    for product_id, title in rows:
        stats.scanned += 1
        stats.last_id = max(stats.last_id, product_id)
        found = product_role(title or "", roles)
        if found is None:
            main_ids.append(product_id)
            continue
        stats.with_role += 1
        stats.by_role[found.role] = stats.by_role.get(found.role, 0) + 1
        ids.append(product_id)
        role.append(found.role)
        host.append(found.host_type)
        cls.append(found.class_id)
        conf.append(found.confidence)
    with conn.transaction():
        if ids:
            cur = conn.execute(
                """
                INSERT INTO product_search_role AS r
                    (product_id, role, host_type, class_id, confidence, rule_set_version,
                     computed_at)
                SELECT u.id, u.role, u.host, u.cls, u.conf, %s, now()
                FROM unnest(%s::bigint[], %s::smallint[], %s::text[], %s::text[],
                            %s::smallint[]) AS u(id, role, host, cls, conf)
                ON CONFLICT (product_id) DO UPDATE
                   SET role = EXCLUDED.role, host_type = EXCLUDED.host_type,
                       class_id = EXCLUDED.class_id, confidence = EXCLUDED.confidence,
                       rule_set_version = EXCLUDED.rule_set_version,
                       computed_at = EXCLUDED.computed_at
                 WHERE (r.role, r.host_type, r.class_id, r.confidence, r.rule_set_version)
                       IS DISTINCT FROM
                       (EXCLUDED.role, EXCLUDED.host_type, EXCLUDED.class_id, EXCLUDED.confidence,
                        EXCLUDED.rule_set_version)
                """,
                (roles.version, ids, role, host, cls, conf),
            )
            stats.written += cur.rowcount
        if main_ids:
            cur = conn.execute(
                "DELETE FROM product_search_role WHERE product_id = ANY(%s::bigint[])", (main_ids,)
            )
            stats.removed += cur.rowcount
    stats.batches += 1


def run_roles(
    conn: psycopg.Connection,
    roles: RoleSet,
    *,
    batch: int = 2000,
    max_batches: int | None = None,
    after_id: int = 0,
    should_stop: Callable[[], bool] = lambda: False,
    before_batch: Callable[[], bool] = lambda: True,
) -> RoleStats:
    """Urunleri kimlik sirasiyla gezer (anahtar kumesi sayfalama); her parti ayri islem."""
    stats = RoleStats(last_id=after_id)
    cursor_id = after_id
    while max_batches is None or stats.batches < max_batches:
        if should_stop() or not before_batch():
            break
        rows = conn.execute(
            "SELECT p.id, p.title FROM product p WHERE p.id > %s ORDER BY p.id LIMIT %s",
            (cursor_id, batch),
        ).fetchall()
        if not rows:
            break
        write_role_batch(conn, roles, ((int(r[0]), r[1]) for r in rows), stats)
        cursor_id = int(rows[-1][0])
    return stats


def known_surfaces(compiled: dict[str, Any]) -> frozenset[str]:
    """Kural setindeki tum tur/sinif yuzeyleri (aday olarak onerilmez)."""
    out: set[str] = set()
    for item in [*compiled.get("types", []), *compiled.get("classes", [])]:
        for surface in item.get("surfaces", []):
            text = surface.get("text")
            if isinstance(text, str):
                out.add(text)
    return frozenset(out)


def type_titles(conn: psycopg.Connection, pattern: str, limit: int) -> list[TitleRow]:
    """Turun yayindaki basliklari ve en ucuz etkin teklif fiyati (para birimiyle).

    `product.min_price` uretimde cogu urunde bos (fiyat teklifte): fiyat teklifden okunur.
    """
    rows = conn.execute(
        f"""SELECT p.id, p.title, o.current_price, o.currency FROM product p
            LEFT JOIN LATERAL (
              SELECT current_price, currency FROM offer
              WHERE product_id = p.id AND is_active AND current_price > 0
              ORDER BY current_price LIMIT 1) o ON TRUE
            WHERE p.publication_state = 'published' AND {_FOLD_SQL} ~ %s
            LIMIT %s""",
        (pattern, limit),
    ).fetchall()
    return [
        TitleRow(int(r[0]), r[1] or "", int(r[2]) if r[2] is not None else None, r[3]) for r in rows
    ]


def brand_words(conn: psycopg.Connection) -> frozenset[str]:
    """Marka kelimeleri: aday olarak onerilmez ("samsung", "xiaomi", "redmi").

    Uretimde `brand` tablosu neredeyse bos (30 Kas: Xiaomi/Samsung yok); siniflandiricinin secilmis
    marka listesi (`classify.brands.KNOWN_BRANDS`: ad, takma ad, tek kelime model adlari) eklenir.
    Cok kelimeli model adi ("apple watch") alinmaz: "watch" bir urun turudur.
    """
    rows = conn.execute(
        "SELECT DISTINCT lower(translate(name, 'ıİIŞşÇçĞğÖöÜüÂâÎîÛû', 'iiissccggoouuaaiiuu'))"
        " FROM brand"
    ).fetchall()
    words = {w for (name,) in rows for w in (name or "").split() if len(w) >= 3}
    return frozenset(words | known_brand_words())


def known_brand_words() -> frozenset[str]:
    from classify.brands import KNOWN_BRANDS

    out: set[str] = set()
    for brand in KNOWN_BRANDS:
        for name in (*brand.aliases, *brand.models):
            folded = fold(name).strip()
            if folded and " " not in folded and len(folded) >= 3:
                out.add(folded)
    return frozenset(out)


def run_mine(
    conn: psycopg.Connection,
    compiled: dict[str, Any],
    *,
    per_type: int = 3000,
    top: int = 20,
    min_support: int = 15,
    only_types: Iterable[str] | None = None,
) -> list[Candidate]:
    section = compiled.get("product_role") or {}
    strip = section.get("strip")
    known = known_surfaces(compiled)
    brands = brand_words(conn)
    wanted = set(only_types) if only_types else None
    out: list[Candidate] = []
    for item in section.get("types", []):
        type_id = item.get("type_id")
        pattern = item.get("pattern")
        if not isinstance(type_id, str) or not isinstance(pattern, str):
            continue
        if wanted is not None and type_id not in wanted:
            continue
        rows = type_titles(conn, pattern, per_type)
        out += mine_type(
            type_id,
            re.compile(pattern),
            rows,
            known,
            strip,
            min_support=min_support,
            top=top,
            brands=brands,
        )
    return out


def write_candidates(conn: psycopg.Connection, candidates: list[Candidate]) -> dict[str, int]:
    """Onerileri yazar; karara baglanmis (kabul/ret) aday DEGISMEZ.

    Bu kosuda cikmayan eski oneri `stale` olur.
    """
    written = 0
    with conn.transaction():
        for c in candidates:
            cur = conn.execute(
                """
                INSERT INTO search_rule_candidate
                    (type_id, lang, surface, stats, score, miner_version)
                VALUES (%s, %s, %s, %s::jsonb, %s, %s)
                ON CONFLICT (type_id, lang, surface) DO UPDATE
                   SET stats = EXCLUDED.stats, score = EXCLUDED.score,
                       miner_version = EXCLUDED.miner_version, updated_at = now(),
                       status = CASE WHEN search_rule_candidate.status = 'stale' THEN 'proposed'
                                     ELSE search_rule_candidate.status END
                 WHERE search_rule_candidate.status IN ('proposed', 'stale')
                """,
                (c.type_id, c.lang, c.surface, json.dumps(c.stats), c.score, MINER_VERSION),
            )
            written += cur.rowcount
        keep = [f"{c.type_id}|{c.lang}|{c.surface}" for c in candidates]
        types = sorted({c.type_id for c in candidates})
        cur = conn.execute(
            """
            UPDATE search_rule_candidate SET status = 'stale', updated_at = now()
            WHERE status = 'proposed' AND type_id = ANY(%s::text[])
              AND (type_id || '|' || lang || '|' || surface) <> ALL(%s::text[])
            """,
            (types, keep),
        )
        stale = cur.rowcount
    return {"written": written, "stale": stale}
