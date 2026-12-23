/** Ornekler 5 Aralik 2026'da gorulen Gratis ve Rossmann sayfalarindan indirgenmistir. */
import { describe, expect, it } from "vitest";
import {
  extractGratisPage,
  extractRossmannPage,
  type ShopElement,
  tlAmounts,
} from "./extract-loyalty-shop.ts";
import { collectionSourceDef } from "./sources.ts";
import { validateIntakeRecord } from "./validate.ts";

const NOW = "2026-12-05T12:00:00.000Z";
const G = "https://www.gratis.com/ruj/beaulis-kiss-it-mat-ruj-p-10131752";
const R = "https://www.rossmann.com.tr/maybelline-serum-ruj-103-p-st25120070";
const G_IMG = "https://api.gratis.retter.io/x/CALL/Image/getImage/10131752-01.jpg";

const el = (
  textContent: string,
  children: Record<string, ShopElement[]> = {},
  attrs: Record<string, string> = {},
  parentElement: ShopElement | null = null,
): ShopElement => ({
  textContent,
  parentElement,
  getAttribute: (name) => attrs[name] ?? null,
  querySelectorAll: (selector) => children[selector] ?? [],
});

function validate(source: string, record: unknown) {
  const def = collectionSourceDef(source);
  if (!def) throw new Error(source);
  return validateIntakeRecord(JSON.parse(JSON.stringify(record)), {
    ...def.rules,
    now: new Date(NOW),
    runStart: new Date(NOW),
  });
}

const ld = (url: string, price: unknown) => [
  JSON.stringify({
    "@type": "Product",
    name: "Ruj",
    brand: { name: "Marka" },
    offers: { url, price, priceCurrency: "TRY" },
  }),
];

describe("kart fiyatli magazalar", () => {
  it("tutar bicimleri", () => {
    expect(tlAmounts("1.199, 00 TL ve 79,50 TL")).toEqual([119900, 7950]);
    expect(tlAmounts("1 Adet")).toEqual([]);
  });

  it("Rossmann liste: kart fiyati kaydedilmez", () => {
    const link = el("Maybelline", {}, { href: new URL(R).pathname });
    const name = el("Serum Ruj 103", {}, { href: new URL(R).pathname });
    const box = el("Serum Ruj 103 609, 00 TL Rossmann Card ile 299, 00 TL", {
      'a[href*="-p-"]': [link, name],
      "a.product-item-link": [name],
    });
    const [item] = extractRossmannPage({
      url: "https://www.rossmann.com.tr/makyaj/ruj",
      observedAt: NOW,
      jsonLdTexts: [],
      dom: el("", { "div.product-item[data-product-sku]": [box] }),
    }).items;
    expect(item).toMatchObject({
      externalId: "st25120070",
      title: "Maybelline Serum Ruj 103",
      priceMinor: 60900,
      basketPriceMinor: null,
    });
    expect(validate("rossmann", item).ok).toBe(true);
  });

  it("Gratis liste: iki tutar karttan once ise belirsizdir", () => {
    const run = (priceText: string) => {
      const href = new URL(G).pathname;
      const box = el(priceText);
      const link = el("", { img: [el("", {}, { alt: "Ruj", src: G_IMG })] }, { href }, box);
      return extractGratisPage({
        url: "https://www.gratis.com/makyaj/ruj-c-5010101",
        observedAt: NOW,
        jsonLdTexts: [],
        dom: el("", { 'a[href*="-p-"]': [link] }),
      }).items;
    };
    const [item] = run("159,00 TLGold&Platinum Özel Fiyat79,50 TL");
    expect(item).toMatchObject({ priceMinor: 15900, basketPriceMinor: null, imageUrl: G_IMG });
    expect(validate("gratis", item).ok).toBe(true);
    expect(run("199,00 TL159,00 TLGold&Platinum 79,50 TL")).toEqual([]);
  });

  it("urun sayfasi: gorunen fiyat JSON-LD ile ayni olmali", () => {
    const page = (price: string) =>
      extractGratisPage({
        url: G,
        observedAt: NOW,
        jsonLdTexts: ld(G, "159.00"),
        dom: el("", { 'p[class*="text-[32px]"]': [el(price)] }),
      }).items;
    expect(page("159,00 TL")[0]).toMatchObject({ priceMinor: 15900, brand: "Marka" });
    expect(page("79,50 TL")).toEqual([]);
  });

  it("verisiz sayfa: urun ve Gratis listesi durdurur, Rossmann bilgi sayfasi sayilmaz", () => {
    const empty = (url: string) => ({ url, observedAt: NOW, jsonLdTexts: [], dom: el("") });
    expect(extractRossmannPage(empty(R)).structureFound).toBe(false);
    expect(extractRossmannPage(empty("https://www.rossmann.com.tr/hakkimizda")).kind).toBe(
      "unknown",
    );
    expect(extractGratisPage(empty("https://www.gratis.com/makyaj-c-501")).kind).toBe(
      "listing_page",
    );
  });
});
