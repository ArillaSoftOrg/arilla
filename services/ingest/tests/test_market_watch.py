from datetime import date, timedelta

from market.watch import drop_of, plausible, read_price

TODAY = date(2027, 1, 10)


def series(*values: int) -> list[tuple[date, int]]:
    return [(TODAY - timedelta(days=len(values) - i), v) for i, v in enumerate(values)]


def test_drop_uses_the_days_before_it_started() -> None:
    drop = drop_of(series(1000, 1000, 1000, 700, 700), 700, TODAY)
    assert drop is not None
    assert (drop["reference"], drop["drop_bp"]) == (1000, 3000)
    assert drop["dropped_at"].date() == TODAY - timedelta(days=2)


def test_no_drop_for_a_small_or_implausible_change() -> None:
    assert drop_of(series(1000, 1000), 900, TODAY) is None
    assert drop_of(series(1000, 1000), 100, TODAY) is None
    assert drop_of([], 100, TODAY) is None


def test_price_far_from_the_last_one_is_not_trusted() -> None:
    assert plausible(900, 1000)
    assert not plausible(100, 1000)
    assert not plausible(2000, 1000)
    assert plausible(500, None)


def test_meta_price_is_the_fallback() -> None:
    reading = read_price('<meta property="product:price:amount" content="9300.00">')
    assert reading is not None and reading.price == 930000
    assert read_price("<html></html>") is None
