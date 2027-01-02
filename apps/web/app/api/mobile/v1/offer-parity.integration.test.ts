/**
 * Web ürün sayfası ile `GET products/{slug}` aynı teklifleri, aynı cümlelerle söyler
 * (karar 0390, 0405). Sayfa render edilir, API gerçek rotadan çağrılır; aynı yerel veritabanı.
 */
import type { MobileProductDetail } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assertLocal, createOfferFixtures } from "../../../urun/[slug]/offer-fixtures.ts";
import { GET } from "./[...path]/route.ts";

vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
  headers: async () => new Headers({ "user-agent": "vitest" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
  permanentRedirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => "/urun/x",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/cache", () => ({
  revalidatePath: () => {},
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

const { slugs, setup, cleanup } = createOfferFixtures("mpar");

const SCENARIOS: [string, string?][] = [
  ["unknown"],
  ["unknownfirst"],
  ["shipping"],
  ["foreign"],
  ["foreignnorate"],
  ["foreigntwo"],
  ["mixed"],
  ["variant"],
  ["variant", "beden:38"],
  ["variant", "beden:40"],
  ["variant", "beden:99"],
  ["variantold"],
  ["variantold", "beden:38"],
  ["stats"],
  ["soldoutcheaper"],
  ["allsoldout"],
  ["foreigncurrencies"],
  ["variantsoldout"],
  ["variantsoldout", "beden:38"],
];

const squash = (value: string) => value.replace(/\s+/g, "");

async function web(key: string, boyut?: string): Promise<Document> {
  const { default: Page } = await import("../../../urun/[slug]/page.tsx");
  const html = renderToStaticMarkup(
    (await Page({
      params: Promise.resolve({ slug: slugs[key] ?? "" }),
      searchParams: Promise.resolve(boyut ? { boyut } : {}),
    })) as ReactElement,
  );
  // @ts-expect-error jsdom tip bildirimi depoda yok; yalnız HTML okumak için kullanılır.
  const { JSDOM } = await import("jsdom");
  return new JSDOM(html).window.document;
}

async function mobile(key: string, boyut?: string): Promise<MobileProductDetail> {
  const path = `products/${slugs[key]}`;
  const response = await GET(
    new Request(
      `http://localhost/api/mobile/v1/${path}${boyut ? `?boyut=${encodeURIComponent(boyut)}` : ""}`,
      { headers: { "user-agent": "ManiCepte/1.0.0 (ios 27) Mobile" } },
    ),
    { params: Promise.resolve({ path: path.split("/") }) },
  );
  expect(response.status).toBe(200);
  return (await response.json()) as MobileProductDetail;
}

beforeAll(async () => {
  assertLocal("DATABASE_URL");
  assertLocal("REDIS_URL");
  vi.stubEnv("PRODUCT_ACCESS", "open");
  vi.stubEnv("MOBILE_API_ENABLED", "true");
  await setup();
});

afterAll(async () => {
  await cleanup();
  await getDatabase().$client.end();
});

describe("ürün teklifleri: web ve mobil parite", () => {
  it.each(SCENARIOS)("%s %s", async (key, boyut) => {
    const [doc, detail] = await Promise.all([web(key, boyut), mobile(key, boyut)]);
    const view = detail.offerView;
    if (!view) throw new Error("offerView yok");
    const page = squash(doc.body.textContent ?? "");
    const says = (...texts: (string | null | undefined)[]) => {
      for (const text of texts) if (text) expect(page).toContain(squash(text));
    };
    const section = (selector: string) => doc.querySelector(selector);

    const { headline } = view;
    if (headline.style === "none") says(headline.message);
    else if (headline.style === "block") says(headline.label, headline.price, headline.hint);
    else says(headline.seenLabel, headline.price, headline.listPrice, headline.saving);
    if (headline.style === "block" && view.variantPicker) {
      expect(detail.product.price).toBe(`${headline.price}'den`);
    } else if (headline.style !== "none") {
      expect(detail.product.price).toBe(headline.price);
    }
    says(...view.sourceLines, ...view.positionLines, view.listPriceNote);

    // Fiyat geçmişi: sayfanın açılış dönemi ne söylüyorsa API de onu söyler (karar 0416).
    const history = detail.priceHistory;
    if (!history) throw new Error("priceHistory yok");
    if (!history.chart) says(history.emptyMessage);
    else {
      const range = history.chart.ranges.find((r) => r.key === history.chart?.defaultRange);
      if (!range) throw new Error("varsayılan dönem yok");
      says(range.sparse?.price, ...(range.sparse?.lines ?? []), ...range.notes);
      for (const stat of range.stats) says(stat.label, stat.value, stat.note);
      if (history.chart.showRanges) says(...history.chart.ranges.map((r) => r.label));
    }

    // Bölümler: web ne gösteriyorsa API de onu, ne eksik ne fazla.
    expect(view.offers !== null).toBe(section("#magazalar") !== null);
    expect(view.foreign !== null).toBe(section("#yurt-disi") !== null);
    expect(view.variantPicker !== null).toBe(section("#secenekler") !== null);

    expect(view.variantPicker?.options.length ?? 0).toBe(
      doc.querySelectorAll("#secenekler li").length,
    );
    for (const option of view.variantPicker?.options ?? []) says(option.label, option.meta);

    // Çıkışlar: aynı teklif, aynı sıra, aynı yüzey.
    const apiExits = [
      ...(view.primary ? [`${view.primary.offerId} ${view.primary.surface}`] : []),
      ...(view.offers?.rows ?? []).map((row) => `${row.offerId} ${row.surface}`),
      ...(view.foreign?.rows ?? []).map((row) => `${row.offerId} ${row.surface}`),
    ];
    const webExits = [...doc.querySelectorAll('a[href^="/git/"]')]
      .filter((a) => !a.closest('section[aria-label="Fiyat ve mağaza"]'))
      .map((a) => {
        const url = new URL(a.getAttribute("href") ?? "", "http://localhost");
        return `${url.pathname.split("/").pop()} ${url.searchParams.get("surface")}`;
      });
    expect([...new Set(apiExits)]).toEqual([...new Set(webExits)]);

    if (view.primary) {
      says(view.primary.label, view.primary.totalLabel, view.primary.stockNote);
      says(view.primary.compareLabel, view.primary.soldOut?.title, view.primary.soldOut?.note);
    }
    if (view.offers) {
      says(view.offers.title, view.offers.countLabel, view.offers.disclaimer);
      if (view.offers.bestOfferId !== null) says(view.offers.bestOfferLabel);
      for (const row of view.offers.rows) {
        says(row.merchantName, row.variantLabel, row.note, row.total, row.shipping);
        says(row.stockLabel, row.difference, row.exitLabel);
      }
    }
    if (view.foreign) {
      says(view.foreign.title, view.foreign.disclaimer);
      for (const row of view.foreign.rows) says(row.price, row.meta, row.exitLabel);
    }
    says(view.fxCredit?.label);

    // Eski uygulama: sözleşme bozulmaz, bilinmeyen stok "Stokta yok" olmaz.
    for (const offer of detail.offers) {
      expect(offer).toEqual({
        offerId: expect.any(Number),
        merchant: expect.any(String),
        price: expect.any(String),
        inStock: expect.any(Boolean),
      });
      const row = view.offers?.rows.find((item) => item.offerId === offer.offerId);
      // Eski liste mağaza düzeyindedir, boyut bilmez; boyutlu stok yalnız `offerView`'dadır.
      if (row && !view.variantPicker) expect(offer.inStock).toBe(row.stock !== "unavailable");
    }
  });

  // Karar 0408: başlık, ana düğmenin gittiği teklifin satın alınabilir fiyatıdır.
  it.each([
    ["unknownfirst", undefined, "120 TL", "Beta'da aç", null],
    ["soldoutcheaper", undefined, "120 TL", "Beta'da aç", null],
    ["allsoldout", undefined, "100 TL", "Alfa'da kontrol et", "Stokta yok, son fiyat"],
    ["mixed", undefined, "100 TL", "Alfa'da kontrol et", "Stokta yok, son fiyat"],
    ["foreigntwo", undefined, "29,99 USD", "Alfa sayfasında aç", null],
    ["foreigncurrencies", undefined, "35,00 USD", "Beta sayfasında aç", null],
    ["variantsoldout", undefined, "120 TL", null, null],
    ["variantsoldout", "beden:38", "100 TL", "Alfa'da kontrol et", "Stokta yok, son fiyat"],
  ])("%s %s heads %s", async (key, boyut, price, button, label) => {
    const [doc, detail] = await Promise.all([web(key, boyut), mobile(key, boyut)]);
    const view = detail.offerView;
    const headline = view?.headline;
    if (!headline || headline.style === "none") throw new Error("başlık yok");
    expect(headline.price).toBe(price);
    expect(view.primary?.label ?? null).toBe(button);
    if (headline.style === "price") expect(headline.seenLabel).toBe(label);
    // Web'in ana düğmesi aynı yere gider; sabit çubuk başka fiyat söylemez.
    const bar = doc.querySelector('section[aria-label="Fiyat ve mağaza"]')?.textContent ?? "";
    expect(squash(bar)).toContain(squash(price));
  });

  it("does not compare different sizes", async () => {
    const none = await mobile("variant");
    expect(none.offerView?.offers?.bestOfferId).toBeNull();
    expect(none.offerView?.offers?.rows.every((row) => row.difference === null)).toBe(true);
  });
});
