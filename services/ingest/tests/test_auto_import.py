"""Toplama kosusu otomatik aktarimi (karar 0228). Veritabanisiz: sorgu yardimcilari sahtedir."""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path
from typing import Any

import pytest

from feeds import auto_import as ai


class Recorder:
    """Alt surec cagrilarini kaydeder; komut onekine gore cikis kodu dondurur."""

    def __init__(self, codes: dict[str, int] | None = None) -> None:
        self.calls: list[list[str]] = []
        self.codes = codes or {}
        self.ids_seen: list[str] = []

    def __call__(self, args: Sequence[str]) -> int:
        call = list(args)
        self.calls.append(call)
        if call[0] == "enrich.products":
            self.ids_seen = Path(call[call.index("--ids-file") + 1]).read_text().split()
        key = " ".join(call[:2]) + (f" {call[3]}" if len(call) > 3 else "")
        for prefix, code in self.codes.items():
            if key.startswith(prefix):
                return code
        return 0


@pytest.fixture
def db(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    state: dict[str, Any] = {
        "pending": [(11, "trendyol"), (12, "trendyol"), (6, "hepsiburada")],
        "carried": ai.CarriedState([], []),
        "missing": {
            "hepsiburada": [5, 6],
            "trendyol": [],
            "n11": [],
            "pttavm": [],
            "pazarama": [],
            "gratis": [],
            "rossmann": [],
            **{s: [] for s in ("koton", "beymen", "dermoeczanem", "damattween", "king", "fakir")},
        },
    }
    monkeypatch.setattr(ai, "pending_merges", lambda conn, sources, limit: state["pending"][:limit])
    monkeypatch.setattr(ai, "carried_state", lambda conn, sources: state["carried"])
    monkeypatch.setattr(
        ai, "missing_vectors", lambda conn, merchant, model, limit: state["missing"][merchant]
    )
    return state


def test_merges_then_publishes_each_merchant_once_then_embeds(db: dict[str, Any]) -> None:
    runner = Recorder()
    result = ai.run_import(object(), ai.Options(), runner)  # type: ignore[arg-type]
    names = [c[0] if c[0] == "enrich.products" else " ".join(c[:2]) for c in runner.calls]
    assert names == [
        "feeds collect-merge",
        "feeds collect-merge",
        "feeds collect-merge",
        "catalog_build identity",
        "catalog_build auto",
        "classify products",
        "catalog_build identity",
        "catalog_build auto",
        "classify products",
        "enrich.products",
    ]
    # Magaza sirasi ilk birlesme sirasidir; her magaza bir kez.
    assert [c[3] for c in runner.calls if c[1] == "auto"] == ["trendyol", "hepsiburada"]
    assert result.merged == [11, 12, 6]
    assert result.published == ["trendyol", "hepsiburada"]
    assert result.embedded == {"hepsiburada": 2}
    assert runner.ids_seen == ["5", "6"]
    assert result.status == "success" and result.exit_code == 0


def test_auto_never_publishes_foreign_and_uses_shared_model(db: dict[str, Any]) -> None:
    runner = Recorder()
    ai.run_import(object(), ai.Options(), runner)  # type: ignore[arg-type]
    auto = next(c for c in runner.calls if c[1] == "auto")
    assert "--allow-foreign" not in auto and "--confirm" in auto
    embed = next(c for c in runner.calls if c[0] == "enrich.products")
    assert embed[embed.index("--model") + 1] == ai.DEFAULT_EMBED_MODEL
    assert embed[embed.index("--batch-size") + 1] == str(ai.DEFAULT_EMBED_BATCH)


def test_busy_auto_is_carried_failed_merge_alarms(db: dict[str, Any]) -> None:
    runner = Recorder({"catalog_build auto trendyol": 4, "feeds collect-merge": 0})
    result = ai.run_import(object(), ai.Options(), runner)  # type: ignore[arg-type]
    assert result.publish_pending == ["trendyol"]
    assert result.published == ["hepsiburada"]
    assert result.exit_code == 0  # atlanan yayin alarm degildir

    runner = Recorder({"feeds collect-merge": 1})
    result = ai.run_import(object(), ai.Options(), runner)  # type: ignore[arg-type]
    assert result.merge_failed == [11, 12, 6]
    assert result.published == []  # birlesmeyen magaza yayinlanmaz
    assert result.exit_code == 1


def test_failed_publish_is_not_retried_every_tick(db: dict[str, Any]) -> None:
    result = ai.run_import(object(), ai.Options(), Recorder({"catalog_build auto": 1}))  # type: ignore[arg-type]
    assert result.publish_failed == ["trendyol", "hepsiburada"]
    assert result.publish_pending == []
    assert result.exit_code == 1


def test_carried_publish_runs_without_new_merges(db: dict[str, Any]) -> None:
    db["pending"] = []
    db["carried"] = ai.CarriedState(["trendyol"], [])
    runner = Recorder()
    result = ai.run_import(object(), ai.Options(), runner)  # type: ignore[arg-type]
    assert result.published == ["trendyol"]


def test_classify_only_approved_sources_and_failure_does_not_alarm(db: dict[str, Any]) -> None:
    db["pending"] = [(1, "pazarama"), (2, "hepsiburada")]
    db["missing"]["hepsiburada"] = []
    runner = Recorder({"classify products": 5})
    result = ai.run_import(object(), ai.Options(), runner)  # type: ignore[arg-type]
    assert [c[3] for c in runner.calls if c[0] == "classify"] == ["hepsiburada"]
    assert result.classify_failed == ["hepsiburada"]
    assert result.published == ["pazarama", "hepsiburada"]
    assert result.status == "partial" and result.exit_code == 0


def test_unpublished_merchant_is_not_classified(db: dict[str, Any]) -> None:
    runner = Recorder({"catalog_build auto": 4})
    ai.run_import(object(), ai.Options(), runner)  # type: ignore[arg-type]
    assert not any(c[0] == "classify" for c in runner.calls)


def test_embed_failure_backs_off_without_alarm(db: dict[str, Any]) -> None:
    result = ai.run_import(object(), ai.Options(), Recorder({"enrich.products": 2}))  # type: ignore[arg-type]
    assert result.embed_failed == ["hepsiburada"]
    assert result.status == "partial" and result.exit_code == 0

    db["pending"] = []
    db["carried"] = ai.CarriedState([], ["hepsiburada"])
    runner = Recorder()
    result = ai.run_import(object(), ai.Options(), runner)  # type: ignore[arg-type]
    assert result.embed_backoff == ["hepsiburada"]
    assert not any(c[0] == "enrich.products" for c in runner.calls)


def test_dry_run_writes_nothing(db: dict[str, Any]) -> None:
    runner = Recorder()
    result = ai.run_import(object(), ai.Options(dry_run=True), runner)  # type: ignore[arg-type]
    assert runner.calls == []
    assert any("collect-merge --run 11" in step for step in result.planned)
    assert any("enrich.products hepsiburada: 2" in step for step in result.planned)


def test_embedding_can_be_disabled(db: dict[str, Any], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AUTO_IMPORT_EMBED_MODEL", "")
    opts = ai.options_from_env(dry_run=False)
    assert opts.embed_model is None
    runner = Recorder()
    ai.run_import(object(), opts, runner)  # type: ignore[arg-type]
    assert not any(c[0] == "enrich.products" for c in runner.calls)


def test_options_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AUTO_IMPORT_SOURCES", "hepsiburada")
    monkeypatch.setenv("AUTO_IMPORT_EMBED_LIMIT", "abc")
    opts = ai.options_from_env(dry_run=True)
    assert opts.sources == ("hepsiburada",)
    assert opts.embed_limit == ai.DEFAULT_EMBED_LIMIT
    assert opts.dry_run


def test_detail_fits_job_run_limit() -> None:
    result = ai.ImportResult(merged=list(range(500)))
    assert result.detail()["merged"].split(",") == [str(i) for i in range(50)]


def test_detail_survives_job_run_bounding() -> None:
    """Ilk uretim turu (30 Kas) liste yazdi; `bounded_detail` listeyi atti, yayin kayboldu.

    Bos metin atilir (okuma tarafi eksik anahtari bos sayar); dolu degerler aynen kalir.
    """
    from db.job_run import bounded_detail

    result = ai.ImportResult(
        merged=[8, 11],
        publish_pending=["trendyol"],
        embedded={"hepsiburada": 5000},
        embed_failed=["trendyol"],
    )
    detail = result.detail()
    assert bounded_detail(detail) == {k: v for k, v in detail.items() if v != ""}
    assert detail["publish_pending"] == "trendyol"
    assert detail["embedded"] == "hepsiburada:5000"
    assert detail["embedded_total"] == 5000


class FakeConn:
    def __init__(self, row: tuple[Any, ...] | None) -> None:
        self.row = row

    def cursor(self) -> FakeConn:
        return self

    def __enter__(self) -> FakeConn:
        return self

    def __exit__(self, *_: object) -> None:
        return None

    def execute(self, *_: object) -> None:
        return None

    def fetchone(self) -> tuple[Any, ...] | None:
        return self.row

    def commit(self) -> None:
        return None


def test_carried_state_reads_flat_detail() -> None:
    sources = ("hepsiburada", "trendyol")
    state = ai.carried_state(FakeConn(("trendyol", "hepsiburada", "", True)), sources)  # type: ignore[arg-type]
    assert state.publish_pending == ["trendyol"]
    assert state.embed_blocked == ["hepsiburada"]
    # Geri cekilme suresi doldu: vektor yeniden denenir; bilinmeyen kaynak yok sayilir.
    state = ai.carried_state(FakeConn(("trendyol,x", "hepsiburada", None, False)), sources)  # type: ignore[arg-type]
    assert state == ai.CarriedState(["trendyol"], [])
    assert ai.carried_state(FakeConn(None), sources) == ai.CarriedState([], [])  # type: ignore[arg-type]
