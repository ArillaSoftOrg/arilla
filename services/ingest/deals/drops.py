"""Pure rules: does a series of verified observations hold a current price drop?

A day without an observation is not filled in. The reference is the median of at least
`MIN_MEDIAN_DAYS` verified days in the 30 days before the drop started; with less history it is
the last verified day before the drop.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

ISTANBUL = ZoneInfo("Europe/Istanbul")
MIN_DROP_PERCENT = 15
#: Larger drops are almost always a wrong price or a different product.
MAX_DROP_PERCENT = 85
MEDIAN_WINDOW = timedelta(days=30)
MIN_MEDIAN_DAYS = 7
MAX_DROP_AGE_DAYS = 7
SPARK_DAYS = 30


@dataclass(frozen=True)
class Observation:
    at: datetime
    price: int
    in_stock: bool | None = None
    variant: str | None = None
    seller: str | None = None


@dataclass(frozen=True)
class Drop:
    current_price: int
    reference_price: int
    method: Literal["previous", "median"]
    dropped_at: datetime
    verified_at: datetime
    spark: list[tuple[str, int]]

    @property
    def savings(self) -> int:
        return self.reference_price - self.current_price

    @property
    def drop_bp(self) -> int:
        return self.savings * 10_000 // self.reference_price


def day_of(at: datetime) -> date:
    return at.astimezone(ISTANBUL).date()


def _median(values: list[int]) -> int:
    ordered = sorted(values)
    middle = len(ordered) // 2
    if len(ordered) % 2:
        return ordered[middle]
    return (ordered[middle - 1] + ordered[middle]) // 2


def _below(price: int, reference: int) -> bool:
    return price * 100 <= reference * (100 - MIN_DROP_PERCENT)


def _daily(observations: Iterable[Observation]) -> list[Observation]:
    """Last observation of each day, oldest first; only the current variant and seller."""
    ordered = sorted(observations, key=lambda item: item.at)
    if not ordered:
        return []
    current = ordered[-1]
    same = {
        day_of(item.at): item
        for item in ordered
        if item.variant == current.variant and item.seller == current.seller and item.price > 0
    }
    return [same[day] for day in sorted(same)]


def find_drop(observations: Iterable[Observation], now: datetime) -> Drop | None:
    days = _daily(observations)
    if len(days) < 2:
        return None
    current = days[-1]
    if current.in_stock is False:
        return None
    # Latest possible start first: `days[start]` is the first day at the dropped level.
    for start in range(len(days) - 1, 0, -1):
        started = day_of(days[start].at)
        before = [item for item in days[:start] if started - day_of(item.at) <= MEDIAN_WINDOW]
        if not before:
            continue
        if len(before) >= MIN_MEDIAN_DAYS:
            method, reference = "median", _median([item.price for item in before])
        else:
            method, reference = "previous", before[-1].price
        if _below(before[-1].price, reference):
            continue
        if not all(_below(item.price, reference) for item in days[start:]):
            continue
        if (day_of(now) - started).days > MAX_DROP_AGE_DAYS:
            return None
        if current.price * 100 < reference * (100 - MAX_DROP_PERCENT):
            return None
        first_day = day_of(now) - timedelta(days=SPARK_DAYS)
        return Drop(
            current_price=current.price,
            reference_price=reference,
            method=method,
            dropped_at=days[start].at,
            verified_at=current.at,
            spark=[
                (day_of(item.at).isoformat(), item.price)
                for item in days
                if day_of(item.at) >= first_day
            ],
        )
    return None
