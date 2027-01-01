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

describe("buildProductOfferView (karar 0402)", () => {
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
