/** Ornekler 5 Aralik 2026'da gorulen PttAVM sayfalarindan indirgenmistir (yalniz okunan alanlar). */
import { describe, expect, it } from "vitest";
import { extractPttavmPage, isPttavmListingPath } from "./extract-pttavm.ts";
import { collectionSourceDef } from "./sources.ts";
import { normalizeTemplateUrls } from "./template.ts";
import { validateIntakeRecord } from "./validate.ts";

const NOW = "2026-12-05T12:00:00.000Z";
const URL_P = "https://www.pttavm.com/hp-255r-g10-dizustu-bilgisayar-p-1506677807";
const URL_L = "https://www.pttavm.com/dizustu-bilgisayar-c-24";
const IMG = "https://cdn-s3.pttavm.com/pimages/592/150/667/4f8e896f.webp";
const price = { currency: "TL", regularPrice: 40398, discountedPrice: 38588.17 };

const page = (url: string, key: string, data: unknown) => {
  const hydration = {
    loaderData: {
      "slug-page": { dehydratedState: { queries: [{ queryKey: [key], state: { data } }] } },
    },
  };
  return extractPttavmPage({
    url,
    observedAt: NOW,
    scriptTexts: [
      `window.__staticRouterHydrationData = JSON.parse(${JSON.stringify(JSON.stringify(hydration))});`,
    ],
    jsonLdTexts: [],
  });
};

function validate(record: unknown) {
  const def = collectionSourceDef("pttavm");
  if (!def) throw new Error("pttavm yok");
  return validateIntakeRecord(JSON.parse(JSON.stringify(record)), {
    ...def.rules,
    now: new Date(NOW),
    runStart: new Date(NOW),
  });
}

const card = {
  id: 1439778848,
  name: "Expertbook P1",
  url: "/expertbook-p1-p-1439778848",
  priceInfo: price,
  image: IMG,
  shop: { id: "37394", shop_name: "Teknoraks" },
};

describe("PttAVM cikaricisi", () => {
  it("urun sayfasi: sepete ozel fiyat satis fiyati degildir", () => {
    const [item] = page(URL_P, "productDetail", {
      success: true,
      data: {
        info: { id: 1506677807, name: "HP 255R G10", brand: "HP", isPurchasable: true },
        cart: { price },
        seo: { jsonLd: [{ "@type": "Product", image: [IMG] }] },
      },
    }).items;
    expect(item).toMatchObject({
      externalId: "1506677807",
      priceMinor: 4039800,
      basketPriceMinor: 3858817,
      gtin: null,
    });
    expect(validate(item).ok).toBe(true);
  });

  it("liste: kayit uretir, baska sayfanin verisini almaz", () => {
    const first = page(URL_L, "categoryInternal", { page: 1, products: [card] });
    expect(first.items[0]).toMatchObject({ priceMinor: 4039800, sellerName: "Teknoraks" });
    expect(validate(first.items[0]).ok).toBe(true);
    const second = page(`${URL_L}?page=2`, "categoryInternal", { page: 1, products: [card] });
    expect(second.items).toEqual([]);
  });

  it("vitrin sayfasi liste degil, sablon sayfalanmaz, verisiz sayfa durdurur", () => {
    expect(isPttavmListingPath("https://www.pttavm.com/kesfet/moda-c-2")).toBeNull();
    expect(normalizeTemplateUrls(`${URL_L}?page=3`, "pttavm").urls).toEqual([URL_L]);
    const blocked = extractPttavmPage({
      url: URL_P,
      observedAt: NOW,
      scriptTexts: [],
      jsonLdTexts: [],
    });
    expect(blocked.structureFound).toBe(false);
  });
});
