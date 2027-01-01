import re

import pytest

from catalog_build.adult import PREFILTER, is_restricted_title


@pytest.mark.parametrize(
    "title",
    [
        "Durex Prezervatif 12'li",
        "Su Bazlı Kayganlaştırıcı Jel 100 ml",
        "Kadın Fantezi Dantelli Gecelik",
        "EROTİK KOSTÜM",
        "Seksi Jartiyerli Takım",
    ],
)
def test_restricted_titles(title: str) -> None:
    assert is_restricted_title(title)
    assert re.search(PREFILTER, title, re.IGNORECASE)


@pytest.mark.parametrize(
    "title",
    [
        "212 Sexy Men Erkek Parfüm",
        "Fantezi Taşlı Kolye",
        "Pamuklu Kadın Gecelik",
        "Yetişkin Bezi 30'lu",
        "Kablo Çekme Kayganlaştırıcı 1 kg",
        "Şişme Bebek Havuzu",
    ],
)
def test_ordinary_titles(title: str) -> None:
    assert not is_restricted_title(title)
