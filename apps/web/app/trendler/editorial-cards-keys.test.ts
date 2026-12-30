// @vitest-environment jsdom
import { LEGACY_TAXONOMY, type TrendSummary } from "@arilla/core";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { TrendlerView } from "./trendler-view.tsx";

/** Regresyon: iki urun AYNI gorsel adresini paylasinca kolaj kareleri React anahtar uyarisi uretmez. */
const same = Array.from({ length: 5 }, (_, i) => ({
  productId: 300 + i,
  title: `Ürün ${i}`,
  brandName: null,
  imageUrl: "https://img.example/ortak.jpg",
}));

function trend(id: number, featured: boolean): TrendSummary {
  return {
    id,
    slug: `ortak-${id}`,
    title: `Koleksiyon ${id}`,
    description: "Açıklama.",
    category: "moda",
    trendType: "evergreen",
    featured,
    activeNow: false,
    heroImageUrl: null,
    heroSource: "product",
    heroCandidates: [],
    productCount: 5,
    startingPrice: null,
    thumbnails: same,
    classification: { primary: "moda-aksesuar", secondary: [], themes: [] },
  };
}

describe("mükerrer görsel adresi (karar 0316 kolaj)", () => {
  it("aynı görsel adresli ürünlerle anahtar uyarısı yok ve dört kare çizilir", () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      act(() =>
        root.render(
          createElement(TrendlerView, {
            trends: [trend(1, true), trend(2, false)],
            taxonomy: LEGACY_TAXONOMY,
            showcases: [],
          }),
        ),
      );
      const tiles = host.querySelectorAll('[data-tiles="4"] > div');
      expect(tiles.length).toBeGreaterThanOrEqual(4);
      const keyWarnings = errors.mock.calls.filter((call) =>
        /same key|unique "key"/i.test(String(call[0])),
      );
      expect(keyWarnings).toEqual([]);
    } finally {
      act(() => root.unmount());
      host.remove();
      errors.mockRestore();
    }
  });
});
