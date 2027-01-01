/**
 * Karar 0412 paritesi: özet fonksiyonu, ürün sayfası (ortak görünüm), arama, link araması ve
 * TypeScript stok sırası aynı teklifi seçer. Durum tablosu Python testiyle ortaktır.
 */
import { readFileSync } from "node:fs";
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { search } from "../search/search.ts";
import type { QueryObject } from "../search/types.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { buildProductOfferView, getProductOfferData } from "./product-offer-view.ts";
import { offerStockState, stockTier } from "./stock-state.ts";

interface Case {
  name: string;
  offers: {
    price: number;
    shipping?: number;
    freeThreshold?: number;
    inStock: boolean;
    stockState?: string;
    trust?: number;
  }[];
  expected: number;
}
const { cases } = JSON.parse(
  readFileSync(
    new URL("../../../db/test-fixtures/purchasable-price-cases.json", import.meta.url),
    "utf8",
  ),
) as { cases: Case[] };

describe("purchasable price parity (decision 0412)", () => {
  const suffix = `pp${Date.now()}`;
  const products: { id: number; slug: string; word: string }[] = [];
  const merchants: number[] = [];
  let db: Database;

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      for (const [index, item] of cases.entries()) {
        const word = `zzq${suffix}k${index}`;
        const product = await client.query(
          `INSERT INTO product (slug, title, publication_state)
           VALUES ($1, $2, 'published') RETURNING id`,
          [word, `Parite ${word}`],
        );
        const id = Number(product.rows[0].id);
        products.push({ id, slug: word, word });
        for (const [n, offer] of item.offers.entries()) {
          const merchant = await client.query(
            `INSERT INTO merchant (slug, name, domain, source_type, trust_score)
             VALUES ($1, $1, $2, 'xml_feed', $3) RETURNING id`,
            [`${word}m${n}`, `${word}m${n}.example.test`, offer.trust ?? 50],
          );
          merchants.push(Number(merchant.rows[0].id));
          await client.query(
            `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, currency,
                                current_price, shipping_cost, free_shipping_threshold, in_stock,
                                attributes_raw)
             VALUES ($1, $2, $3, $4, $5, 'TRY', $6, $7, $8, $9, $10)`,
            [
              merchants.at(-1),
              id,
              `${word}o${n}`,
              `https://example.test/${word}/${n}`,
              `Parite ${word}`,
              offer.price,
              offer.shipping ?? null,
              offer.freeThreshold ?? null,
              offer.inStock,
              JSON.stringify(offer.stockState ? { stock_state: offer.stockState } : {}),
            ],
          );
        }
        await client.query("SELECT refresh_product_aggregates(ARRAY[$1]::bigint[])", [id]);
      }
    });
  });

  afterAll(async () => {
    await withOwnerClient(async (client) => {
      const ids = products.map((product) => product.id);
      await client.query("DELETE FROM offer WHERE product_id = ANY($1)", [ids]);
      await client.query("DELETE FROM product WHERE id = ANY($1)", [ids]);
      await client.query("DELETE FROM merchant WHERE id = ANY($1)", [merchants]);
    });
  });

  it("SQL stock order equals the TypeScript one", async () => {
    for (const inStock of [true, false]) {
      for (const declared of [null, "unknown", "in_stock"]) {
        const row = await db.execute<{ tier: number }>(
          sql`SELECT offer_stock_tier(${inStock}, ${declared}) AS tier`,
        );
        const stockUnknown = offerStockState(inStock, declared) === "unknown";
        expect(row.rows[0]?.tier, `${inStock}/${declared}`).toBe(
          stockTier({ inStock, stockUnknown }),
        );
      }
    }
  });

  it.each(cases.map((item, index) => [item.name, index] as const))("%s", async (_name, index) => {
    const product = products[index];
    const item = cases[index];
    if (!product || !item) throw new Error("fixture yok");

    const summary = await db.execute<{ min_price: string }>(
      sql`SELECT min_price FROM product WHERE id = ${product.id}`,
    );
    expect(Number(summary.rows[0]?.min_price), "product.min_price").toBe(item.expected);

    const view = buildProductOfferView(await getProductOfferData(db, product.id, null), new Date());
    expect(view.headline, "product page").toMatchObject({ priceKurus: item.expected });
    expect(view.exit?.priceKurus, "main button").toBe(item.expected);

    const query: QueryObject = {
      intent: "browse",
      anchor: null,
      text: product.word,
      filters: {},
      style_tags: [],
      sort: "lowest_price",
      unparsed: product.word,
      confidence: 1,
    };
    const result = await search(db, query);
    const card = result.items.find((hit) => hit.productId === product.id);
    expect(card?.minPrice, "search card").toBe(item.expected);

    // Bütçe süzgeci gösterilen fiyatla çalışır.
    const within = await search(db, { ...query, filters: { price_max: item.expected } });
    expect(within.items.map((hit) => hit.productId)).toContain(product.id);
    const below = await search(db, { ...query, filters: { price_max: item.expected - 1 } });
    expect(below.items.map((hit) => hit.productId)).not.toContain(product.id);
  });
});
