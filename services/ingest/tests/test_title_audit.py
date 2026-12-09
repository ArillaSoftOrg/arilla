"""Baslik turu denetimi (karar 0261): dogrulama, aday secimi, idempotent yazim, maliyet izi."""

from __future__ import annotations

import hashlib

import pytest

from title_audit import batch
from title_audit.gemini import (
    MODEL_VERSION,
    ClassifyError,
    Judgement,
    Usage,
    parse_judgements,
)


class FakeCursor:
    def __init__(self, conn: FakeConn) -> None:
        self.conn = conn
        self._rows: list[tuple] = []

    def __enter__(self) -> FakeCursor:
        return self

    def __exit__(self, *_: object) -> None:
        return None

    def execute(self, sql: str, params: dict | None = None) -> None:
        self.conn.executed.append((" ".join(sql.split()), params))
        if "FROM product p" in sql and "ORDER BY p.id" in sql:
            after, limit = params["after"], params["limit"]
            self._rows = [r for r in self.conn.catalog if r[0] > after][:limit]

    def fetchall(self) -> list[tuple]:
        return self._rows

    def fetchone(self) -> tuple | None:
        return self._rows[0] if self._rows else None


class FakeConn:
    def __init__(self, catalog: list[tuple[int, str]]) -> None:
        self.catalog = catalog
        self.executed: list[tuple[str, dict | None]] = []
        self.commits = 0

    def cursor(self) -> FakeCursor:
        return FakeCursor(self)

    def commit(self) -> None:
        self.commits += 1

    def sql(self, needle: str) -> list[dict | None]:
        return [p for s, p in self.executed if needle in s]


class FakeClassifier:
    model_version = MODEL_VERSION

    def __init__(self, fail: bool = False, drop: set[int] | None = None) -> None:
        self.calls: list[list[tuple[int, str]]] = []
        self.fail = fail
        self.drop = drop or set()

    def classify(self, items):
        self.calls.append(list(items))
        if self.fail:
            raise ClassifyError("http_500")
        js = [
            Judgement(
                pid,
                "laptop" if "Laptop" in t else "mouse pad",
                "main" if "Laptop" in t else "accessory",
                0.9,
            )
            for pid, t in items
            if pid not in self.drop
        ]
        return js, Usage(100, 50, 150)


CATALOG = [(1, "Dell Laptop 16GB"), (2, "Mouse Pad Large"), (3, "HP Laptop"), (4, "Fan for Laptop")]


def test_parse_judgements_validates_and_drops_bad_rows():
    value = [
        {"i": 0, "type": "  Laptop  ", "role": "main", "confidence": 0.9},
        {"i": 1, "type": "bag", "role": "weird", "confidence": 0.9},  # rol gecersiz
        {"i": 7, "type": "bag", "role": "main", "confidence": 0.9},  # aralik disi
        {"i": 0, "type": "dup", "role": "part", "confidence": 0.5},  # yinelenen
        {"i": 2, "type": "x" * 200, "role": "part", "confidence": 5},  # kirpilir
        {"i": True, "type": "b", "role": "main", "confidence": 1},  # bool indeks
        "junk",
    ]
    out = parse_judgements(value, [10, 11, 12])
    assert [(j.product_id, j.product_type[:6], j.role, j.confidence) for j in out] == [
        (10, "laptop", "main", 0.9),
        (12, "xxxxxx", "part", 1.0),
    ]
    assert len(out[1].product_type) == 80


def test_parse_judgements_rejects_non_list():
    with pytest.raises(ClassifyError):
        parse_judgements({"a": 1}, [1])


def test_title_hash_matches_sql_md5_and_like_escapes():
    assert batch.title_hash("Dizüstü") == hashlib.md5("Dizüstü".encode()).hexdigest()
    assert batch.like_pattern("a%b_c\\") == r"%a\%b\_c\\%"


def test_run_writes_judgements_usage_and_advances_cursor():
    conn, clf = FakeConn(CATALOG), FakeClassifier()
    stats = batch.run(conn, clf, "laptop", limit=10, chunk=2)
    assert [len(c) for c in clf.calls] == [2, 2]
    assert (stats.seen, stats.written, stats.calls, stats.stopped) == (4, 4, 2, "done")
    upserts = conn.sql("INSERT INTO product_title_type")
    assert [u["pid"] for u in upserts] == [1, 2, 3, 4]
    assert upserts[0]["hash"] == batch.title_hash("Dell Laptop 16GB")
    assert upserts[0]["role"] == "main" and upserts[1]["role"] == "accessory"
    usage_rows = conn.sql("INSERT INTO api_usage")
    assert len(usage_rows) == 2  # her cagri api_usage'a yazilir (kural 9)
    assert usage_rows[0]["operation"] == "title_audit" and usage_rows[0]["units"] == 150


def test_run_respects_limit_and_after_id():
    conn, clf = FakeConn(CATALOG), FakeClassifier()
    stats = batch.run(conn, clf, "laptop", limit=1, chunk=40, after_id=2)
    assert [pid for pid, _ in clf.calls[0]] == [3]
    assert stats.seen == 1


def test_missing_judgements_are_skipped_not_written():
    conn, clf = FakeConn(CATALOG), FakeClassifier(drop={2})
    stats = batch.run(conn, clf, "laptop", limit=10, chunk=40)
    assert (stats.written, stats.skipped) == (3, 1)
    assert 2 not in [u["pid"] for u in conn.sql("INSERT INTO product_title_type")]


def test_run_stops_after_consecutive_errors_without_writing():
    conn, clf = FakeConn(CATALOG * 5), FakeClassifier(fail=True)
    # ids tekrar etmesin
    conn.catalog = [(i + 1, "Laptop") for i in range(20)]
    stats = batch.run(conn, clf, "laptop", limit=100, chunk=2)
    assert stats.stopped == "errors" and stats.errors == batch.MAX_CONSECUTIVE_ERRORS
    assert conn.sql("INSERT INTO product_title_type") == []
    assert conn.sql("INSERT INTO api_usage") == []


def test_run_honours_stop_signal_and_deadline():
    conn = FakeConn(CATALOG)
    s = batch.run(conn, FakeClassifier(), "laptop", limit=10, should_stop=lambda: True)
    assert s.stopped == "signal" and s.seen == 0
    ticks = iter([0.0, 100.0])
    s = batch.run(
        conn, FakeClassifier(), "laptop", limit=10, max_seconds=5, clock=lambda: next(ticks)
    )
    assert s.stopped == "max_seconds"


def test_cost_micros_unpriced_without_rate_and_estimated_with(monkeypatch):
    u = Usage(1_000_000, 1_000_000, 2_000_000)
    monkeypatch.delenv("TITLE_AUDIT_TRY_PER_USD", raising=False)
    assert batch.cost_micros(u) == 0
    monkeypatch.setenv("TITLE_AUDIT_TRY_PER_USD", "40")
    # (0.25 + 1.5) USD x 40 = 70 TRY = 70_000_000 mikro
    assert batch.cost_micros(u) == 70_000_000
    monkeypatch.setenv("TITLE_AUDIT_TRY_PER_USD", "abc")
    assert batch.cost_micros(u) == 0


def test_candidate_sql_is_idempotent_by_model_and_hash():
    sql = " ".join(batch.CANDIDATES_SQL.split())
    assert (
        "t.product_id IS NULL OR t.model_version <> %(mv)s OR t.title_hash <> md5(p.title)" in sql
    )
    assert "publication_state = 'published'" in sql
