"""Kanarya, saglayicinin parti sinirina uyar (karar 0228: paylasilan servis, parti 4).

Uretimde ilk otomatik aktarim turu 8 altin metni tek cagride gonderdi ve uzak saglayici
"parti 8 > sinir 4" ile reddetti; kanarya kosinuslar dogruyken BASARISIZ sayildi.
"""

from __future__ import annotations

from collections.abc import Sequence
from types import SimpleNamespace

import pytest

from enrich.canary import _embed_in_batches


class LimitedProvider:
    def __init__(self, limit: int) -> None:
        self.limit = limit
        self.calls: list[int] = []

    @property
    def text_batch_size(self) -> int:
        return self.limit

    def embed_texts(self, texts: Sequence[str]) -> SimpleNamespace:
        if len(texts) > self.limit:
            raise RuntimeError(f"parti {len(texts)} > sinir {self.limit}")
        self.calls.append(len(texts))
        return SimpleNamespace(vectors=[[float(len(t))] for t in texts])


def test_splits_into_provider_batches_and_keeps_order() -> None:
    provider = LimitedProvider(4)
    texts = [f"metin {'x' * i}" for i in range(9)]
    vectors = _embed_in_batches(provider, texts)
    assert provider.calls == [4, 4, 1]
    assert vectors == [[float(len(t))] for t in texts]


def test_single_call_when_within_limit() -> None:
    provider = LimitedProvider(32)
    assert len(_embed_in_batches(provider, ["a", "b"])) == 2
    assert provider.calls == [2]


def test_provider_error_still_fails_closed() -> None:
    class Broken(LimitedProvider):
        def embed_texts(self, texts: Sequence[str]) -> SimpleNamespace:
            raise RuntimeError("servis yok")

    with pytest.raises(RuntimeError):
        _embed_in_batches(Broken(4), ["a"])
