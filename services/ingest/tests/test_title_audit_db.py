"""Baslik turu denetimi entegrasyonu (karar 0261): gercek PostgreSQL, uygulama rolu baglantisi.

Dogrulananlar: SQL gecerli ve yetkiler yeterli, yazim idempotent (ikinci kosu model cagirmaz),
baslik degisince yeniden denetim, taslak urun atlanir, LIKE ozel karakterleri kacirilir,
her cagri api_usage'a yazilir.
"""

from __future__ import annotations

from collections.abc import Iterator

import psycopg
import pytest

from db.connection import database_url
from title_audit import batch
from title_audit.gemini import MODEL_VERSION, Judgement, Usage

pytestmark = pytest.mark.integration

PREFIX = "ta-test-"


class Clf:
    model_version = MODEL_VERSION

    def __init__(self) -> None:
        self.titles: list[str] = []

    def classify(self, items):
        self.titles += [t for _, t in items]
        return [Judgement(pid, "laptop", "main", 0.9) for pid, _ in items], Usage(10, 5, 15)


@pytest.fixture
def owner() -> Iterator[psycopg.Connection]:
    with psycopg.connect(database_url("DATABASE_URL_OWNER"), autocommit=True) as conn:
        yield conn
        conn.execute(f"DELETE FROM product WHERE slug LIKE '{PREFIX}%'")
        conn.execute("DELETE FROM api_usage WHERE operation = 'title_audit'")
        conn.execute("DELETE FROM merchant WHERE slug = 'ta-test'")


def _add(owner: psycopg.Connection, key: str, title: str, state: str = "published") -> int:
    row = owner.execute(
        "INSERT INTO product (slug, title, publication_state, source_merchant_id,"
        " source_external_id) VALUES (%s, %s, %s, %s, %s) RETURNING id",
        (
            PREFIX + key,
            title,
            state,
            None if state == "published" else _merchant(owner),
            None if state == "published" else key,
        ),
    ).fetchone()
    assert row is not None
    return int(row[0])


def _merchant(owner: psycopg.Connection) -> int:
    row = owner.execute(
        "INSERT INTO merchant (name, slug, domain, source_type)"
        " VALUES ('ta-test', 'ta-test', 'ta-test.example', 'xml_feed') "
        "ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id"
    ).fetchone()
    assert row is not None
    return int(row[0])


def test_run_is_idempotent_and_requeues_changed_titles(owner: psycopg.Connection) -> None:
    a = _add(owner, "a", "Zzqx Laptop 16GB")
    _add(owner, "b", "Zzqx Backpack")  # terim yok
    _add(owner, "d", "Zzqx Laptop Draft", state="draft")  # yayinda degil
    with psycopg.connect(database_url("DATABASE_URL")) as app:
        clf = Clf()
        s1 = batch.run(app, clf, "zzqx laptop", limit=10)
        assert (s1.seen, s1.written) == (1, 1)
        assert clf.titles == ["Zzqx Laptop 16GB"]
        assert batch.report(app, "zzqx laptop", MODEL_VERSION) == (1, 1)

        s2 = batch.run(app, clf, "zzqx laptop", limit=10)
        assert s2.seen == 0 and clf.titles == ["Zzqx Laptop 16GB"]  # model tekrar cagrilmadi

        owner.execute("UPDATE product SET title = 'Zzqx Laptop 32GB' WHERE id = %s", (a,))
        s3 = batch.run(app, clf, "zzqx laptop", limit=10)
        assert s3.written == 1 and clf.titles[-1] == "Zzqx Laptop 32GB"

        # farkli model surumu eski satiri yeniden aday yapar
        class Clf2(Clf):
            model_version = "other/p9"

        assert batch.run(app, Clf2(), "zzqx laptop", limit=10).written == 1

    row = owner.execute(
        "SELECT product_type, product_role, model_version FROM product_title_type "
        "WHERE product_id = %s",
        (a,),
    ).fetchone()
    assert row == ("laptop", "main", "other/p9")
    n = owner.execute("SELECT count(*) FROM api_usage WHERE operation = 'title_audit'").fetchone()
    assert n is not None and n[0] == 3


def test_like_wildcards_in_term_are_literal(owner: psycopg.Connection) -> None:
    _add(owner, "w1", "Zzqx 100% Laptop")
    _add(owner, "w2", "Zzqx 100X Laptop")
    with psycopg.connect(database_url("DATABASE_URL")) as app:
        clf = Clf()
        batch.run(app, clf, "100% laptop", limit=10)
    assert clf.titles == ["Zzqx 100% Laptop"]
