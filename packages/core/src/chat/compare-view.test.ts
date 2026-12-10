import { describe, expect, it } from "vitest";
import type { SearchResultItem } from "../search/result-types.ts";
import { buildComparisonView } from "./compare-view.ts";

const item = (productId: number, over: Partial<SearchResultItem> = {}): SearchResultItem =>
  ({
    productId,
    title: `Ürün ${productId}`,
    minPrice: 100_000,
    brandName: null,
    merchantName: null,
    offerCount: 1,
    ...over,
  }) as SearchResultItem;

describe("buildComparisonView", () => {
  it("computes the price gap from the shown prices, relative to the higher one", () => {
    const view = buildComparisonView([
      item(1, { minPrice: 224_900 }),
      item(2, { minPrice: 199_900 }),
    ]);
    expect(view?.priceGap).toEqual({
      amountTry: 250,
      percent: 11,
      approximate: false,
      startingPrices: false,
    });
    expect(view?.items.map((i) => i.productId)).toEqual([1, 2]);
  });

  it("marks converted and starting prices, and gives no gap when a price is missing", () => {
    const converted = buildComparisonView([
      item(1, { foreignPrice: { currency: "USD" } as SearchResultItem["foreignPrice"] & object }),
      item(2, { priceFromVariants: true }),
    ]);
    expect(converted?.priceGap).toMatchObject({ approximate: true, startingPrices: true });
    expect(buildComparisonView([item(1), item(2, { minPrice: null })])?.priceGap).toBeNull();
  });

  it("keeps unknown values empty and drops rows nobody knows", () => {
    const view = buildComparisonView([
      item(1, { title: "Termos 1,18 L", brandName: "Alfa" }),
      item(2, { title: "Termos 0.89L" }),
    ]);
    expect(view?.rows.map((r) => r.key)).toEqual(["brand", "offers", "titleValues"]);
    expect(view?.rows[0]?.values).toEqual(["Alfa", null]);
    expect(view?.rows[2]?.values).toEqual(["1,18 L", "0.89L"]);
    // Kullanıcının yazdığı belirteç "fark" olarak tekrarlanmaz.
    const asked = buildComparisonView(view?.items ?? [], "1,18 l ile 0,89 l");
    expect(asked?.rows.map((r) => r.key)).toEqual(["brand", "offers"]);
  });

  it("needs two or three distinct products", () => {
    expect(buildComparisonView([item(1)])).toBeNull();
    expect(buildComparisonView([item(1), item(1)])).toBeNull();
    expect(buildComparisonView([item(1), item(2), item(3), item(4)])).toBeNull();
    expect(buildComparisonView([item(1), item(2), item(3)])?.items).toHaveLength(3);
  });
});
