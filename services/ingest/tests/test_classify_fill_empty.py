"""`--fill-empty-only` (karar 0243): dolu marka/kategori, kendi yazdigi dahil, degismez."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest

from classify import run as run_mod
from classify.decide import Decision
from feeds import auto_import as ai


def _row(brand: int | None, category: int | None, wrote: bool) -> run_mod._Row:
    return run_mod._Row(
        product_id=1,
        title="t",
        brand_id=brand,
        category_id=category,
        merchant_id=1,
        brand_raw=None,
        category_raw=None,
        prev_brand=brand,
        prev_category=category,
        prev_wrote_brand=wrote,
        prev_wrote_category=wrote,
        prev_rule_version=6,
    )


def _catalog() -> Any:
    return SimpleNamespace(brand_by_key={"yeni": 90}, id_by_path={"yeni/yol": 91})


def _decision() -> Decision:
    return Decision(
        category_path="yeni/yol",
        category_basis="title",
        confidence=90,
        brand_name="Yeni",
        brand_basis="title",
        compatible=(),
        detail=None,
    )


def test_owned_values_are_rewritten_by_default_but_kept_when_fill_empty_only() -> None:
    row = _row(brand=10, category=20, wrote=True)
    assert run_mod._target(row, _decision(), _catalog()) == (90, 91)
    assert run_mod._target(row, _decision(), _catalog(), fill_empty_only=True) == (10, 20)


def test_empty_fields_are_still_filled() -> None:
    assert run_mod._target(
        _row(None, None, False), _decision(), _catalog(), fill_empty_only=True
    ) == (90, 91)
    # Marka dolu, kategori bos: yalniz kategori dolar.
    assert run_mod._target(
        _row(10, None, False), _decision(), _catalog(), fill_empty_only=True
    ) == (10, 91)


def test_fill_empty_only_cannot_combine_with_owned_only() -> None:
    with pytest.raises(run_mod.ClassifyAborted):
        run_mod.classify_products(object(), fill_empty_only=True, owned_only=True)  # type: ignore[arg-type]


def test_auto_import_never_rewrites_filled_values() -> None:
    assert "--fill-empty-only" in ai.classify_args("hepsiburada")
    assert "--owned-only" not in ai.classify_args("hepsiburada")
