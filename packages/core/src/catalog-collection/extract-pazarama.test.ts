/** Ornekler 5 Aralik 2026'da gorulen Pazarama sayfalarindan indirgenmistir. */
import { describe, expect, it } from "vitest";
import { type DomElement, extractPazaramaPage, pazaramaMoney } from "./extract-pazarama.ts";
import { collectionSourceDef } from "./sources.ts";
import { validateIntakeRecord } from "./validate.ts";

const NOW = "2026-12-05T12:00:00.000Z";
const URL_P = "https://www.pazarama.com/muggo-davila-erkek-bot-p-8682498214880";
const URL_L = "https://www.pazarama.com/bilgisayar-ve-tablet-k-K04016";
const IMG = "https://img.pzrmcdn.com/asset/8682498214880/images/a.jpg";

/** Secici -> ogeler; yalniz cikaricinin sordugu seciciler. */
const el = (
  textContent: string,
  children: Record<string, DomElement[]> = {},
  attrs: Record<string, string> = {},
): DomElement => ({
  textContent,
  getAttribute: (name) => attrs[name] ?? null,
  querySelectorAll: (selector) => children[selector] ?? [],
});

const card = (children: Record<string, DomElement[]>) =>
  el(
    "",
    {
      '[data-testid="base-product-card-price-container"]': [el("", children)],
      '[data-testid="product-card-image-list"] img': [el("", {}, { src: IMG })],
    },
    { href: "/muggo-davila-erkek-bot-p-8682498214880", title: "Muggo Davila Bot" },
  );

const listing = (cards: DomElement[]) =>
  extractPazaramaPage({
    url: URL_L,
    observedAt: NOW,
    jsonLdTexts: [],
    dom: el("", { 'a[href*="-p-"]': cards }),
  });

const product = (offerPrice: number, dom: DomElement) =>
  extractPazaramaPage({
    url: URL_P,
    observedAt: NOW,
    jsonLdTexts: [
      JSON.stringify({
        "@type": "Product",
        url: URL_P,
        name: "Muggo Davila Bot",
        brand: { name: "MUGGO" },
        image: IMG,
        offers: { price: offerPrice, priceCurrency: "TRY", seller: "MUGGO" },
      }),
    ],
    dom,
  });

const discounted = el("", {
  "p.text-4xl": [el("1.999,80 TL")],
  '[data-testid="product-card-discount"]': [el("", { "div.text-4xl": [el("999,90 TL")] })],
});

function validate(record: unknown) {
  const def = collectionSourceDef("pazarama");
  if (!def) throw new Error("pazarama yok");
  return validateIntakeRecord(JSON.parse(JSON.stringify(record)), {
    ...def.rules,
    now: new Date(NOW),
    runStart: new Date(NOW),
  });
}

describe("Pazarama cikaricisi", () => {
  it("liste: sepette fiyati satis fiyati sayilmaz", () => {
    const [item] = listing([
      card({
        p: [el("Son 10 Günün En Düşük Fiyatı"), el("2.799,80 TL")],
        span: [el("Sepette")],
        div: [el("1.399,90 TL")],
      }),
    ]).items;
    expect(item).toMatchObject({ priceMinor: 279980, basketPriceMinor: 139990, imageUrl: IMG });
    expect(validate(item).ok).toBe(true);
  });

  it("liste: indirimsiz tek fiyat; etiketsiz iki fiyat belirsizdir", () => {
    expect(listing([card({ p: [el("2.099,00 TL")] })]).items[0]?.priceMinor).toBe(209900);
    expect(listing([card({ p: [el("2.099,00 TL")], div: [el("1.000,00 TL")] })]).items).toEqual([]);
  });

  it("urun: JSON-LD fiyati capraz denetimdir", () => {
    const [item] = product(999.9, discounted).items;
    expect(item).toMatchObject({ priceMinor: 199980, basketPriceMinor: 99990, brand: "MUGGO" });
    expect(validate(item).ok).toBe(true);
    expect(product(1234, discounted).items).toEqual([]);
  });

  it("urun: en dusuk fiyat rozetinde asil fiyat kirmizi ogeden okunur", () => {
    const dom = el("", {
      "p.text-lg.font-bold.text-red-600": [el("29.999,00 TL")],
      '[data-testid="product-card-discount"]': [el("", { "div.text-4xl": [el("28.799,04 TL")] })],
    });
    expect(product(28799.04, dom).items[0]).toMatchObject({
      priceMinor: 2999900,
      basketPriceMinor: 2879904,
    });
  });

  it("verisiz sayfa kosuyu durdurur", () => {
    expect(listing([]).structureFound).toBe(false);
    expect(pazaramaMoney("12 x 4.399,76 TL")).toBeNull();
  });
});
