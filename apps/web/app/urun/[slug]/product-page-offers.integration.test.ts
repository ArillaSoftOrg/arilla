/**
 * Ürün sayfasının teklif, fiyat, stok, kargo, kur ve varyant metinleri. Kurallar
 * `packages/core`'a taşınırken davranış değişmesin diye sayfanın söylediklerini sabitler.
 * Gerçek yerel Postgres; yalnız `next/*` taklit edilir.
 */
import { createDatabase, getDatabase } from "@arilla/db";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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

function assertLocal(name: string): string {
  const url = process.env[name];
  if (!url) throw new Error(`${name} tanımlı değil`);
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(new URL(url).hostname)) {
    throw new Error(`${name} yerel değil; bu test yalnızca yerel veritabanında çalışır.`);
  }
  return url;
}

type OwnerClient = ReturnType<typeof createDatabase>["$client"];
let pool: OwnerClient;

const suffix = `pdpo-${Date.now().toString(36)}`;
const merchants: number[] = [];
const products: number[] = [];
const slugs: Record<string, string> = {};

interface OfferSeed {
  price: number;
  inStock?: boolean;
  unknownStock?: boolean;
  currency?: string;
  shipping?: number;
  freeFrom?: number;
  listPrice?: number;
  observedDaysAgo?: number[];
  variants?: { size: string; price?: number; inStock?: boolean }[];
}

async function addProduct(key: string, offers: OfferSeed[]): Promise<number> {
  const slug = `${key}-${suffix}`;
  slugs[key] = slug;
  const row = await pool.query(
    `INSERT INTO product (slug, title, min_price, offer_count) VALUES ($1, $2, $3, $4) RETURNING id`,
    [slug, `Sayfa ${key}`, offers[0]?.price, offers.length],
  );
  const id = Number(row.rows[0].id);
  products.push(id);
  for (const [index, offer] of offers.entries()) {
    const inserted = await pool.query(
      `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price,
                          currency, in_stock, is_active, shipping_cost, free_shipping_threshold,
                          list_price, attributes_raw, last_seen_at)
       VALUES ($1, $2, $3, 'https://example.test/x', $4, $5, $6, $7, TRUE, $8, $9, $10, $11,
               date_trunc('day', now()))
       RETURNING id`,
      [
        merchants[index],
        id,
        `${slug}-${index}`,
        `Sayfa ${key}`,
        offer.price,
        offer.currency ?? "TRY",
        offer.inStock ?? true,
        offer.shipping ?? null,
        offer.freeFrom ?? null,
        offer.listPrice ?? null,
        offer.unknownStock ? { stock_state: "unknown" } : {},
      ],
    );
    const offerId = Number(inserted.rows[0].id);
    for (const daysAgo of offer.observedDaysAgo ?? []) {
      await pool.query(
        `INSERT INTO price_point (offer_id, price, in_stock, observed_at)
         VALUES ($1, $2, TRUE, date_trunc('day', now()) - make_interval(days => $3))`,
        [offerId, offer.price, daysAgo],
      );
    }
    for (const variant of offer.variants ?? []) {
      await pool.query(
        `INSERT INTO offer_variant (offer_id, external_id, size_label, size_norm, in_stock,
                                    price_override)
         VALUES ($1, $2, $2, $2, $3, $4)`,
        [offerId, variant.size, variant.inStock ?? true, variant.price ?? null],
      );
    }
  }
  return id;
}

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
  pool = createDatabase(assertLocal("DATABASE_URL_OWNER")).$client;
  for (const label of ["Alfa", "Beta"]) {
    const row = await pool.query(
      `INSERT INTO merchant (slug, name, domain, source_type)
       VALUES ($1, $2, $3, 'xml_feed') RETURNING id`,
      [`${label}-${suffix}`.toLowerCase(), label, `${label}-${suffix}.example.test`],
    );
    merchants.push(Number(row.rows[0].id));
  }
  await pool.query(
    `INSERT INTO fx_rate (source, base, quote, rate, rate_kind, effective_date)
     VALUES ('tcmb', 'USD', 'TRY', 40, 'forex_selling', current_date)
     ON CONFLICT DO NOTHING`,
  );

  await addProduct("unknown", [{ price: 10_000, inStock: false, unknownStock: true }]);
  await addProduct("unknownfirst", [
    { price: 10_000, inStock: false },
    { price: 12_000, inStock: false, unknownStock: true },
  ]);
  await addProduct("shipping", [
    { price: 10_000, shipping: 3_000, listPrice: 15_000 },
    { price: 11_500, shipping: 3_000, freeFrom: 11_000 },
  ]);
  await addProduct("foreign", [{ price: 2_999, currency: "USD", observedDaysAgo: [1, 0] }]);
  await addProduct("foreignnorate", [{ price: 2_999, currency: "GBP" }]);
  await addProduct("foreigntwo", [
    { price: 2_999, currency: "USD" },
    { price: 3_500, currency: "USD" },
  ]);
  await addProduct("mixed", [
    { price: 10_000, inStock: false },
    { price: 1_000, currency: "USD" },
  ]);
  await addProduct("variant", [
    {
      price: 10_000,
      shipping: 1_000,
      variants: [{ size: "38" }, { size: "40", price: 15_000, inStock: false }],
    },
    { price: 12_000, variants: [{ size: "40" }] },
  ]);
  await addProduct("variantold", [
    { price: 10_000, observedDaysAgo: [10], variants: [{ size: "38" }] },
    { price: 12_000, observedDaysAgo: [10], variants: [{ size: "40" }] },
  ]);
  const stats = await addProduct("stats", [
    { price: 10_000, listPrice: 20_000, observedDaysAgo: [89, 0] },
  ]);
  await pool.query(
    `INSERT INTO product_price_stats (product_id, drop_count_90d, list_price_inflated,
                                      list_price_raised_at)
     VALUES ($1, 2, TRUE, now() - interval '5 days')`,
    [stats],
  );
});

afterAll(async () => {
  await pool.query("DELETE FROM product_price_stats WHERE product_id = ANY($1)", [products]);
  // Fiyat gözlemi olan teklif silinemez (kural 4); o kayıtlar kalır.
  await pool.query(
    `DELETE FROM offer o WHERE o.merchant_id = ANY($1)
        AND NOT EXISTS (SELECT 1 FROM price_point p WHERE p.offer_id = o.id)`,
    [merchants],
  );
  await pool.query(
    "DELETE FROM product p WHERE p.id = ANY($1) AND NOT EXISTS (SELECT 1 FROM offer o WHERE o.product_id = p.id)",
    [products],
  );
  await pool.end();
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
