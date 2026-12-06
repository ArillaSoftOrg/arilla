import { describe, expect, it } from "vitest";
import { recentToDiscoveryItems } from "./recent-discovery-items.ts";

const base = { productId: 7, href: "/urun/x", title: "Ürün", offerCount: 3 };

describe("recentToDiscoveryItems", () => {
  it("fiyat, mağaza sayısı ve bağlantıyı korur", () => {
    const [item] = recentToDiscoveryItems(
      [{ ...base, imageUrl: "https://c/x.jpg", minPrice: 129900 }],
      "Fiyatı incele",
    );
    expect(item).toMatchObject({ id: "7", href: "/urun/x", metaLabel: "3 mağaza" });
    expect(item?.priceLabel).toContain("1.299");
  });
  it("fiyat yoksa yedek etiket, görsel yoksa boş yüzey, mağaza yoksa meta yok", () => {
    const [item] = recentToDiscoveryItems(
      [{ ...base, imageUrl: null, minPrice: null, offerCount: 0 }],
      "Fiyatı incele",
    );
    expect(item).toMatchObject({ imageUrl: "", priceLabel: "Fiyatı incele" });
    expect(item).not.toHaveProperty("metaLabel");
  });
});
