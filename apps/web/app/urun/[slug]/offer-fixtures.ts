/**
 * Web ürün sayfası testi ile mobil parite testinin ortak ürün kurulumu: iki yüzey aynı satırlar
 * üzerinde karşılaştırılır. Yalnız yerel veritabanında kullanılır.
 */
import { createDatabase } from "@arilla/db";

export function assertLocal(name: string): string {
  const url = process.env[name];
  if (!url) throw new Error(`${name} tanımlı değil`);
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(new URL(url).hostname)) {
    throw new Error(`${name} yerel değil; bu test yalnızca yerel veritabanında çalışır.`);
  }
  return url;
}

export function createOfferFixtures(prefix: string) {
  type OwnerClient = ReturnType<typeof createDatabase>["$client"];
  let pool: OwnerClient;

  const suffix = `${prefix}-${Date.now().toString(36)}`;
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

  async function setup(): Promise<void> {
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
    await addProduct("soldoutcheaper", [{ price: 10_000, inStock: false }, { price: 12_000 }]);
    await addProduct("allsoldout", [
      { price: 10_000, inStock: false },
      { price: 12_000, inStock: false },
    ]);
    await addProduct("foreigncurrencies", [
      { price: 1_000, currency: "GBP" },
      { price: 3_500, currency: "USD" },
    ]);
    await addProduct("variantsoldout", [
      { price: 10_000, variants: [{ size: "38", inStock: false }] },
      { price: 12_000, variants: [{ size: "40" }] },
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
  }

  async function cleanup(): Promise<void> {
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
  }

  return { suffix, slugs, setup, cleanup };
}
