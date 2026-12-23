"""n11 kimlik kurali (karar 0240): adres sonundaki sayi teklif kimligidir."""

from catalog_build.policy import POLICIES
from feeds.intake import SOURCES

URL = "https://www.n11.com/urun/lenovo-ideapad-slim-3-87245634"


def test_n11_identity_matches_url_suffix():
    policy = POLICIES["n11"]
    match = policy.url_pattern.match(URL)
    assert match and match.group(1) == "87245634"
    assert policy.url_pattern.match(URL + "?magaza=x") is None
    assert policy.id_pattern.match("87245634")


def test_n11_intake_source():
    source = SOURCES["n11"]
    assert source.merchant_slug == "n11"
    assert source.config["url_hosts"] == ["n11.com"]
    assert source.config["hold_variant_change"] is True
