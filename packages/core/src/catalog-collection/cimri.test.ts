import { describe, expect, it } from "vitest";
import { cimriHistory, cimriProductId, cimriRecord } from "./cimri.ts";

const path = "/sarjli-supurgeler/en-ucuz-x-fiyatlari,25";
const history = {
  data: { priceHistoryV2: { lastDay: "2026-03-02", prices: [30163.66, 0, 12999] } },
};
const product = {
  "@type": "Product",
  sku: "25",
  name: "X",
  brand: { name: "B" },
  offers: {
    offers: [
      {
        price: 10.5,
        priceCurrency: "TRY",
        url: "https://s.example/p-1",
        seller: { name: "N11/a" },
      },
      { price: 9, priceCurrency: "USD", url: "https://s.example/p-2", seller: { name: "Z" } },
    ],
  },
};

describe("cimri parsing", () => {
  it("reads the id from a product path only", () => {
    expect(cimriProductId(path)).toBe("25");
    expect(cimriProductId("/indirimli-urunler")).toBeNull();
  });
  it("dates history newest first and drops empty days", () => {
    expect(cimriHistory(history)).toEqual([
      ["2026-02-28", 1299900],
      ["2026-03-02", 3016366],
    ]);
    expect(cimriHistory({})).toEqual([]);
  });
  it("keeps TRY offers and splits store from seller", () => {
    const record = cimriRecord({ path, jsonLd: [product], history, observedAt: "t" });
    expect(record?.offers).toEqual([
      {
        url: "https://s.example/p-1",
        merchant: "N11",
        seller: "a",
        price: 1050,
        inStock: null,
        condition: null,
      },
    ]);
  });
  it("rejects a page for another product", () => {
    expect(
      cimriRecord({ path, jsonLd: [{ ...product, sku: "9" }], history, observedAt: "t" }),
    ).toBeNull();
  });
});
