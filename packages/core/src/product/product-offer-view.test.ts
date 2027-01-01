import { describe, expect, it } from "vitest";
import type { ProductForeignOffer } from "../offers/product-foreign-offers.ts";
import type { MerchantOffer } from "../search/result-types.ts";
import { buildProductOfferView, type ProductOfferData } from "./product-offer-view.ts";

const NOW = new Date("2027-01-15T12:00:00Z");

const offer = (offerId: number, total: number, extra: Partial<MerchantOffer> = {}) =>
  ({
    offerId,
    merchantName: `M${offerId}`,
    currentPrice: total,
    listPrice: null,
    effectiveShipping: 0,
    effectiveTotal: total,
    inStock: true,
    stockUnknown: false,
    ...extra,
  }) as MerchantOffer;

const foreign = (offerId: number, extra: Partial<ProductForeignOffer> = {}) =>
  ({
    offerId,
    merchantName: "F",
    currency: "USD",
    priceMinor: 999,
    sourceStatus: "unknown",
    approx: null,
    ...extra,
  }) as ProductForeignOffer;

const data = (extra: Partial<ProductOfferData> = {}): ProductOfferData => ({
  merchantOffers: [],
  comparison: { mode: "simple" },
  priceStats: null,
  foreignOffers: [],
  unverifiedForeign: null,
  variantHistory: null,
  foreignHistory: null,
  priceHistory: [],
  sightingFallback: null,
  ...extra,
});

describe("buildProductOfferView (karar 0404)", () => {
  it("TL teklifi varken yurt dışı teklif başlığa ve tabloya girmez", () => {
    const view = buildProductOfferView(
      data({
        merchantOffers: [offer(1, 100, { inStock: false })],
        foreignOffers: [foreign(9)],
      }),
      NOW,
    );
    expect(view.headline.kind).toBe("offer");
    expect(view.exit?.offer.offerId).toBe(1);
    expect(view.foreignHeadline).toBeNull();
    expect(view.foreignList.map((item) => item.offerId)).toEqual([9]);
    expect(view.soldOut).toBe(true);
    expect(view.bestOfferId).toBeNull();
  });

  it("tek yurt dışı teklif başlıkta durur, listede yinelenmez", () => {
    const view = buildProductOfferView(data({ foreignOffers: [foreign(9)] }), NOW);
    expect(view.headline).toMatchObject({ kind: "foreign" });
    expect(view.foreignList).toEqual([]);
    expect(view.exit).toBeNull();
  });

  it("kaynağın son sürümünde olmayan yurt dışı teklif 'son görülen'dir", () => {
    const view = buildProductOfferView(
      data({ foreignOffers: [foreign(9, { sourceStatus: "not_current" })] }),
      NOW,
    );
    expect(view.sighting).toEqual({ observedOn: null });
    expect(view.history.unverified).toBe(true);
  });

  it("hiç teklif yoksa doğrulanamama bilgisi taşınır", () => {
    const unverifiedForeign = { count: 2, lastConfirmedAt: NOW };
    const view = buildProductOfferView(data({ unverifiedForeign }), NOW);
    expect(view.headline).toEqual({ kind: "none", unverifiedForeign });
  });

  it("fark vurgulanan teklife göredir; stoğu bilinmeyen, stokta olmayandan önce gelir", () => {
    const view = buildProductOfferView(
      data({
        merchantOffers: [
          offer(1, 100, { inStock: false }),
          offer(2, 120, { inStock: false, stockUnknown: true }),
        ],
      }),
      NOW,
    );
    expect(view.primaryOffer?.offerId).toBe(2);
    expect(view.cheapest?.offerId).toBe(1);
    expect(view.offerRows.map((row) => row.differenceKurus)).toEqual([-20, 0]);
    expect(view.soldOut).toBe(false);
  });
});

describe("satın alınabilir fiyat (karar 0408)", () => {
  const soldOut = { inStock: false } as const;
  const unknown = { inStock: false, stockUnknown: true } as const;

  it("heads the price of the offer the main button opens, not a cheaper sold-out one", () => {
    const view = buildProductOfferView(
      data({
        merchantOffers: [offer(1, 100, soldOut), offer(2, 120, { listPrice: 200 })],
      }),
      NOW,
    );
    expect(view.headline).toEqual({ kind: "offer", priceKurus: 120, listPriceKurus: 200 });
    expect(view.exit?.offer.offerId).toBe(2);
    expect(view.exit?.priceKurus).toBe(120);
    expect(view.headlineSoldOut).toBe(false);
  });

  it("treats unknown stock as a candidate, never as sold out", () => {
    const view = buildProductOfferView(
      data({ merchantOffers: [offer(1, 100, soldOut), offer(2, 130, unknown)] }),
      NOW,
    );
    expect(view.headline).toMatchObject({ priceKurus: 130 });
    expect(view.exit?.offer.offerId).toBe(2);
    expect(view.headlineSoldOut).toBe(false);
    expect(view.soldOut).toBe(false);
  });

  it("marks the price when every offer is sold out and claims nothing about it", () => {
    const view = buildProductOfferView(
      data({
        merchantOffers: [offer(1, 100, soldOut), offer(2, 120, soldOut)],
        priceHistory: [{ date: "2027-01-01", minPriceKurus: 100 }],
      }),
      NOW,
    );
    expect(view.headline).toMatchObject({ priceKurus: 100 });
    expect(view.headlineSoldOut).toBe(true);
    expect(view.bestOfferId).toBeNull();
    expect(view.positionLines).toEqual([]);
  });

  it("keeps the TL headline when a foreign offer is purchasable and TL is sold out", () => {
    const view = buildProductOfferView(
      data({ merchantOffers: [offer(1, 100, soldOut)], foreignOffers: [foreign(9)] }),
      NOW,
    );
    expect(view.headline.kind).toBe("offer");
    expect(view.headlineSoldOut).toBe(true);
  });
});
