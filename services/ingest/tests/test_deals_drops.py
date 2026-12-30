"""Price drop rules (decision 0379). Synthetic series."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from deals.categories import section_of
from deals.drops import Observation, find_drop

NOW = datetime(2026, 12, 30, 12, tzinfo=UTC)


def obs(days_ago: int, price: int, **extra: object) -> Observation:
    return Observation(NOW - timedelta(days=days_ago), price, **extra)  # type: ignore[arg-type]


def test_two_verified_days_use_previous_observation() -> None:
    drop = find_drop([obs(4, 10_000), obs(0, 8_000)], NOW)
    assert drop is not None
    assert (drop.method, drop.reference_price, drop.drop_bp) == ("previous", 10_000, 2000)


def test_same_day_observations_are_not_history() -> None:
    assert find_drop([obs(0, 10_000), Observation(NOW, 8_000)], NOW) is None


def test_below_fifteen_percent_is_not_a_drop() -> None:
    assert find_drop([obs(3, 10_000), obs(0, 8_600)], NOW) is None


def test_persisting_drop_keeps_its_start() -> None:
    drop = find_drop([obs(5, 10_000), obs(3, 8_000), obs(0, 8_000)], NOW)
    assert drop is not None
    assert drop.dropped_at == NOW - timedelta(days=3)


def test_recovered_price_is_not_a_drop() -> None:
    assert find_drop([obs(5, 10_000), obs(3, 8_000), obs(0, 9_500)], NOW) is None


def test_old_drop_is_ignored() -> None:
    assert find_drop([obs(20, 10_000), obs(10, 8_000), obs(0, 8_000)], NOW) is None


def test_seven_days_before_the_drop_switch_to_median() -> None:
    history = [obs(day, 10_000) for day in range(3, 9)] + [obs(2, 20_000)]
    drop = find_drop([*history, obs(0, 8_000)], NOW)
    assert drop is not None
    assert (drop.method, drop.reference_price) == ("median", 10_000)


def test_median_ignores_a_one_day_spike() -> None:
    history = [obs(day, 10_000) for day in range(2, 9)] + [obs(1, 15_000)]
    assert find_drop([*history, obs(0, 10_000)], NOW) is None


def test_other_seller_or_variant_is_not_compared() -> None:
    assert find_drop([obs(3, 10_000, seller="a"), obs(0, 8_000, seller="b")], NOW) is None
    assert find_drop([obs(3, 10_000, variant="s"), obs(0, 8_000, variant="m")], NOW) is None


def test_implausible_drop_and_stock_out_are_rejected() -> None:
    assert find_drop([obs(3, 10_000), obs(0, 1_000)], NOW) is None
    assert find_drop([obs(3, 10_000), obs(0, 8_000, in_stock=False)], NOW) is None


def test_spark_holds_only_observed_days() -> None:
    drop = find_drop([obs(9, 10_000), obs(0, 8_000)], NOW)
    assert drop is not None
    assert drop.spark == [("2026-12-21", 10_000), ("2026-12-30", 8_000)]


def test_sections_are_an_allow_list() -> None:
    assert section_of("giyim/kadin/elbise", "Elbise") == "moda"
    assert section_of(None, "Elbise") is None
    assert section_of("ek-hizmetler/garanti", "Garanti") is None
    assert section_of("moda/kadin-giyim/ic-giyim", "Takım") is None
    assert section_of("giyim/kadin", "Dantelli Sütyen") is None
