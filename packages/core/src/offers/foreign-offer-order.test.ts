import { describe, expect, it } from "vitest";
import { compareForeignOffers, type ProductForeignOffer } from "./product-foreign-offers.ts";

const offer = (
  offerId: number,
  currency: string,
  priceMinor: number,
  approxTryMinor: number | null,
  sourceStatus: ProductForeignOffer["sourceStatus"] = "unknown",
) =>
  ({
    offerId,
    currency,
    priceMinor,
    sourceStatus,
    approx: approxTryMinor === null ? null : { approxTryMinor },
  }) as ProductForeignOffer;

const ids = (offers: ProductForeignOffer[]) =>
  [...offers].sort(compareForeignOffers).map((item) => item.offerId);

describe("yurt dışı teklif sırası (karar 0408)", () => {
  it("compares through the shared TL rate across currencies", () => {
    expect(ids([offer(1, "USD", 3500, 140_000), offer(2, "EUR", 2000, 90_000)])).toEqual([2, 1]);
  });

  it("puts an offer without a rate after comparable ones", () => {
    expect(ids([offer(1, "GBP", 100, null), offer(2, "USD", 3500, 140_000)])).toEqual([2, 1]);
  });

  it("compares unrated offers only within their currency and keeps newest first on ties", () => {
    expect(ids([offer(1, "GBP", 300, null), offer(2, "GBP", 200, null)])).toEqual([2, 1]);
    expect(ids([offer(1, "USD", 100, 4000), offer(2, "USD", 100, 4000)])).toEqual([1, 2]);
  });

  it("does not let a cheaper offer that left the source lead", () => {
    expect(
      ids([offer(1, "USD", 100, 4000, "not_current"), offer(2, "USD", 200, 8000, "current")]),
    ).toEqual([2, 1]);
  });
});
