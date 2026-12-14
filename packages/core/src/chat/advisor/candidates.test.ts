import { describe, expect, it } from "vitest";
import { type AdvisorItem, buildEvidence, selectAdvisorCandidates } from "./evidence.ts";

const item = (productId: number, title: string, price = 100000): AdvisorItem => ({
  productId,
  slug: `p-${productId}`,
  title,
  brandName: null,
  merchantName: "Trendyol",
  minPrice: price,
});

const grid = [
  item(1, "Vivo Y04 Cep Telefonu Yeşil"),
  item(2, "UZ MOBİLE Tuşlu Telefon - Asker Telefonu - Yerli Üretim UZ Beyaz", 209900),
  item(3, "UZ MOBİLE Tuşlu Telefon - Asker Telefonu - Yerli Üretim UZ", 209900),
  item(4, "UZ Mobile Tuşlu Telefon Asker Telefonu Yerli Üretim UZ", 209900),
  item(5, "Xiaomi Redmi 13 8GB RAM 256GB Pembe", 1549900),
];

describe("selectAdvisorCandidates", () => {
  it("drops near-identical listings but keeps order and distinct products", () => {
    const picked = selectAdvisorCandidates(grid).map((i) => i.productId);
    expect(picked).toEqual([1, 2, 5]);
  });

  it("does not change the shown-list stats", () => {
    const context = buildEvidence(grid);
    expect(context.items.map((i) => i.productId)).toEqual([1, 2, 5]);
    expect(context.shown?.count).toBe(5);
  });

  it("keeps genuinely different variants", () => {
    const picked = selectAdvisorCandidates([
      item(1, "Apple iPhone 16 Pro 128 GB Çöl Titanyum"),
      item(2, "Apple iPhone 16 Pro Max 512 GB Doğal Titanyum Yenilenmiş"),
    ]);
    expect(picked).toHaveLength(2);
  });

  it("treats titles that differ only in a number as different products", () => {
    const picked = selectAdvisorCandidates([
      item(1, "Acme Telefon 1"),
      item(2, "Acme Telefon 2"),
      item(3, "Lenovo IdeaPad Slim 3 dizüstü bilgisayar"),
      item(4, "Lenovo IdeaPad Slim 4 dizüstü bilgisayar"),
    ]);
    expect(picked.map((i) => i.productId)).toEqual([1, 2, 3, 4]);
  });
});
