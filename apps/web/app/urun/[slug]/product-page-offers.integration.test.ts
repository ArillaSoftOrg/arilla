/**
 * Ürün sayfasının teklif, fiyat, stok, kargo, kur ve varyant metinleri. Kurallar
 * `packages/core`'a taşınırken davranış değişmesin diye sayfanın söylediklerini sabitler.
 * Gerçek yerel Postgres; yalnız `next/*` taklit edilir.
 */
import { getDatabase } from "@arilla/db";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assertLocal, createOfferFixtures } from "./offer-fixtures.ts";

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

const { suffix, slugs, setup, cleanup } = createOfferFixtures("pdpo");

/** Koşuya özgü değerleri (son ek, teklif kimliği, tarih, saat) sabitler. */
const normalize = (text: string) =>
  text
    .replaceAll(suffix, "SON")
    .replace(/\/git\/\d+/g, "/git/N")
    .replace(/\d{1,2}\.\d{2}\.\d{4}( \d{2}:\d{2})?/g, "TARIH");

async function render(key: string, query: Record<string, string> = {}): Promise<Document> {
  const { default: Page } = await import("./page.tsx");
  const html = renderToStaticMarkup(
    (await Page({
      params: Promise.resolve({ slug: slugs[key] ?? "" }),
      searchParams: Promise.resolve(query),
    })) as ReactElement,
  );
  // @ts-expect-error jsdom tip bildirimi depoda yok; yalnız HTML okumak için kullanılır.
  const { JSDOM } = await import("jsdom");
  return new JSDOM(html).window.document;
}

/** Sayfanın teklif ve fiyat hakkında söyledikleri. */
async function facts(key: string, query: Record<string, string> = {}) {
  const doc = await render(key, query);
  const text = (selector: string) =>
    [...doc.querySelectorAll(selector)].map((node) => normalize(node.textContent ?? ""));
  return {
    price: text('[class*="priceBlock"]'),
    variants: text("#secenekler li"),
    primary: text('[class*="primaryOffer"]'),
    offers: [...text("#magazalar h2"), ...text("#magazalar li"), ...text("#magazalar > p")],
    foreign: [...text("#yurt-disi li"), ...text("#yurt-disi > p")],
    bar: text('section[aria-label="Fiyat ve mağaza"]'),
    history: text("#fiyat-gecmisi > p"),
    exits: [...doc.querySelectorAll('a[href^="/git/"]')].map(
      (a) => `${normalize(a.getAttribute("href") ?? "")} ${a.textContent}`,
    ),
  };
}

beforeAll(async () => {
  vi.stubEnv("PRODUCT_ACCESS", "open");
  assertLocal("DATABASE_URL");
  await setup();
});

afterAll(async () => {
  await cleanup();
  await getDatabase().$client.end();
});

describe("ürün sayfası: teklif metinleri", () => {
  it.each([
    "unknown",
    "unknownfirst",
    "shipping",
    "foreign",
    "foreignnorate",
    "foreigntwo",
    "mixed",
    "variant",
    "stats",
    "variantold",
  ])("%s", async (key) => {
    expect(await facts(key)).toMatchSnapshot();
  });

  it.each(["beden:38", "beden:40", "beden:99"])("variant %s", async (boyut) => {
    expect(await facts("variant", { boyut })).toMatchSnapshot();
  });

  it("variantold beden:38", async () => {
    expect(await facts("variantold", { boyut: "beden:38" })).toMatchSnapshot();
  });

  it("never compares different sizes", async () => {
    const none = await facts("variant");
    expect(none.offers.join(" ")).not.toContain("Fark:");
    expect(none.offers.join(" ")).not.toContain("En uygun fiyat");
    const selected = await facts("variant", { boyut: "beden:38" });
    expect(selected.offers).toEqual([]);
    expect(selected.primary.join(" ")).toContain("Alfa'da aç");
  });
});
