"""Negatif eslesme kural seti toplu isleri, gercek PostgreSQL (karar 0225, migration 0122).

Kurulum SAHIP rolle; isler UYGULAMA rolu baglantisiyla (uretimdeki gibi). Dogrulananlar: etkin surum
yokken yazim yok; rol yalniz aksesuar/parca basliginda; ikinci kosu hicbir satiri yeniden yazmaz;
ana urune donen urunun satiri silinir; aday yazimi karara baglanmis adaya dokunmaz.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from pathlib import Path

import psycopg
import pytest

from db.connection import database_url
from search_rules import run as run_mod
from search_rules.roles import role_set

pytestmark = pytest.mark.integration

FIXTURE = Path(__file__).resolve().parents[3] / "docs" / "eval-data" / "rule-head-parity.json"
VERSION = 9_225
PREFIX = "test-srules"

TITLES = {
    "main_vacuum": "Philips Dikey Şarjlı Süpürge 25000 Pa",
    "main_feature": "Filtresi Yıkanabilir Dikey Süpürge",
    "hose": "Süpürge Hortumu Philips Uyumlu 1,5 m",
    "bag": "Staubsaugerbeutel 10 Stück für Bosch",
    "case": "iPhone 15 Uyumlu Silikon Kılıf",
    "bottle": "Paslanmaz Çelik Su Şişesi 750 ml",
}


def _owner() -> psycopg.Connection:
    return psycopg.connect(database_url("DATABASE_URL_OWNER"), autocommit=True)


def _app() -> psycopg.Connection:
    return psycopg.connect(database_url("DATABASE_URL"), autocommit=True)


def _cleanup(conn: psycopg.Connection) -> None:
    conn.execute(
        "DELETE FROM product_search_role WHERE product_id IN "
        "(SELECT id FROM product WHERE slug LIKE %s)",
        (f"{PREFIX}-%",),
    )
    conn.execute("DELETE FROM product WHERE slug LIKE %s", (f"{PREFIX}-%",))
    conn.execute("DELETE FROM search_rule_set WHERE version = %s", (VERSION,))
    conn.execute("DELETE FROM search_rule_candidate WHERE type_id = 'zz_test_type'")


@pytest.fixture
def seeded() -> Iterator[dict[str, int]]:
    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
    with _owner() as conn:
        _cleanup(conn)
        if conn.execute("SELECT 1 FROM search_rule_set WHERE state = 'active'").fetchone():
            pytest.skip("veritabaninda baska bir etkin kural seti var")
        ids: dict[str, int] = {}
        for key, title in TITLES.items():
            row = conn.execute(
                """INSERT INTO product
                     (slug, title, min_price, max_price, offer_count, in_stock_count)
                   VALUES (%s, %s, 1000, 1000, 1, 1) RETURNING id""",
                (f"{PREFIX}-{key}", title),
            ).fetchone()
            ids[key] = int(row[0])
        compiled = {
            "schema": 1,
            "types": [],
            "classes": [],
            "rules": [],
            "product_role": fixture["product_role"],
        }
        conn.execute(
            """INSERT INTO search_rule_set (version, state, compiled, content_hash, rule_count)
               VALUES (%s, 'retired', %s::jsonb, repeat('a', 64), 0)""",
            (VERSION, json.dumps(compiled)),
        )
    try:
        yield ids
    finally:
        with _owner() as conn:
            _cleanup(conn)


def _roles(conn: psycopg.Connection, ids: dict[str, int]) -> dict[str, tuple]:
    rows = conn.execute(
        "SELECT product_id, role, host_type, class_id, rule_set_version FROM product_search_role"
        " WHERE product_id = ANY(%s)",
        (list(ids.values()),),
    ).fetchall()
    by_id = {v: k for k, v in ids.items()}
    return {by_id[r[0]]: tuple(r[1:]) for r in rows}


def test_roles_written_idempotent_and_removed(seeded: dict[str, int]) -> None:
    after = min(seeded.values()) - 1
    with _app() as conn:
        assert run_mod.load_active(conn) is None
        with _owner() as owner:
            owner.execute(
                "UPDATE search_rule_set SET state = 'active' WHERE version = %s", (VERSION,)
            )
        version, compiled = run_mod.load_active(conn)
        roles = role_set(version, compiled)

        first = run_mod.run_roles(conn, roles, batch=100, after_id=after)
        got = _roles(conn, seeded)
        assert got == {
            "hose": (2, "vacuum", "hose", VERSION),
            "bag": (3, "vacuum", "dust_bag", VERSION),
            "case": (1, None, "case", VERSION),
        }
        assert first.written == 3

        second = run_mod.run_roles(conn, roles, batch=100, after_id=after)
        assert second.written == 0
        assert second.removed == 0

        with _owner() as owner:
            owner.execute(
                "UPDATE product SET title = 'Bosch Akku Staubsauger Serie 6' WHERE id = %s",
                (seeded["bag"],),
            )
        third = run_mod.run_roles(conn, roles, batch=100, after_id=after)
        assert third.removed == 1
        assert "bag" not in _roles(conn, seeded)
        with _owner() as owner:
            owner.execute(
                "UPDATE search_rule_set SET state = 'retired' WHERE version = %s", (VERSION,)
            )


def test_candidates_do_not_touch_decided(seeded: dict[str, int]) -> None:
    from search_rules.mine import Candidate

    def cand(surface: str, score: float) -> Candidate:
        return Candidate("zz_test_type", surface, "tr", score, {"support": 20, "match": "stem"})

    with _app() as conn:
        assert (
            run_mod.write_candidates(conn, [cand("motoru", 0.8), cand("kapagi", 0.6)])["written"]
            == 2
        )
        with _owner() as owner:
            owner.execute(
                "UPDATE search_rule_candidate SET status = 'rejected'"
                " WHERE type_id = 'zz_test_type' AND surface = 'kapagi'"
            )
        result = run_mod.write_candidates(conn, [cand("kapagi", 0.9), cand("contasi", 0.7)])
        rows = dict(
            conn.execute(
                "SELECT surface, status FROM search_rule_candidate WHERE type_id = 'zz_test_type'"
            ).fetchall()
        )
        assert rows == {"motoru": "stale", "kapagi": "rejected", "contasi": "proposed"}
        assert result == {"written": 1, "stale": 1}


def test_mine_reads_offer_price_and_skips_brands(seeded: dict[str, int]) -> None:
    """Fiyat teklifden okunur (`product.min_price` bos olabilir), katalog markasi onerilmez."""
    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
    compiled = {"schema": 1, "types": [], "classes": [], "product_role": fixture["product_role"]}
    with _owner() as owner:
        m = owner.execute(
            "INSERT INTO merchant (slug, name, domain, source_type)"
            " VALUES (%s, 'Kural Madencilik', %s, 'xml_feed') RETURNING id",
            (f"{PREFIX}-m", f"{PREFIX}.example.test"),
        ).fetchone()[0]
        owner.execute(
            "INSERT INTO brand (slug, name, name_norm) VALUES (%s, 'Zqbrandx', 'zqbrandx')",
            (f"{PREFIX}-brand",),
        )
        for i in range(30):
            for title, price in (
                (f"Süpürge Zqcontasi Uyumlu {i}", 2_000),
                (f"Süpürge Zqbrandx Uyumlu {i}", 2_000),
                (f"Dikey Süpürge Zqmodel{i} Ana Cihaz", 400_000),
            ):
                pid = owner.execute(
                    "INSERT INTO product (slug, title, offer_count, in_stock_count)"
                    " VALUES (%s, %s, 1, 1) RETURNING id",
                    (f"{PREFIX}-mine-{i}-{price}-{len(title)}", title),
                ).fetchone()[0]
                owner.execute(
                    "INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw,"
                    " current_price, is_active, in_stock)"
                    " VALUES (%s, %s, %s, %s, %s, %s, TRUE, TRUE)",
                    (m, pid, f"x{pid}", f"https://{PREFIX}.example.test/{pid}", title, price),
                )
    try:
        with _app() as conn:
            out = run_mod.run_mine(
                conn, compiled, per_type=5000, min_support=10, only_types=["vacuum"]
            )
        surfaces = {c.surface: c for c in out}
        assert "zqcontasi" in surfaces
        assert surfaces["zqcontasi"].stats["price_ratio"] is not None
        assert not any("zqbrandx" in s for s in surfaces)
    finally:
        with _owner() as owner:
            owner.execute(
                "DELETE FROM offer WHERE product_id IN (SELECT id FROM product WHERE slug LIKE %s)",
                (f"{PREFIX}-mine-%",),
            )
            owner.execute("DELETE FROM product WHERE slug LIKE %s", (f"{PREFIX}-mine-%",))
            owner.execute("DELETE FROM merchant WHERE slug = %s", (f"{PREFIX}-m",))
            owner.execute("DELETE FROM brand WHERE slug = %s", (f"{PREFIX}-brand",))
