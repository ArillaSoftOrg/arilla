/**
 * Karar 0366: "Daha uygun fiyatlı alternatifler" iddiası. Kendi kataloğunu kurar; her aday
 * süzgecin tek bir kuralını sınar.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { findCheaperAlternatives } from "./cheaper-alternatives.ts";

interface Offer {
  price: number;
  shipping?: number;
  inStock?: boolean;
  currency?: string;
  stockState?: string;
  variants?: { label: string; price: number }[];
}

const suffix = `cheaper-${Date.now().toString(36)}`;
const productIds: number[] = [];
let merchantId = 0;
let db: Database;
const ids: Record<string, number> = {};

async function addProduct(key: string, title: string, offers: Offer[]): Promise<number> {
  return withOwnerClient(async (client) => {
    const inserted = await client.query(
      `INSERT INTO product (slug, title, min_price, offer_count, in_stock_count)
       VALUES ($1, $2, $3, $4, 1) RETURNING id`,
      [`${key}-${suffix}`, title, offers[0]?.price ?? null, offers.length],
    );
    const id = Number(inserted.rows[0].id);
    productIds.push(id);
    ids[key] = id;
    for (const [index, offer] of offers.entries()) {
      const row = await client.query(
        `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price,
                            shipping_cost, in_stock, currency, attributes_raw, is_active)
         VALUES ($1, $2, $3, 'https://example.test/x', $4, $5, $6, $7, $8, $9, TRUE)
         RETURNING id`,
        [
          merchantId,
          id,
          `${key}-${index}-${suffix}`,
          title,
          offer.price,
          offer.shipping ?? 0,
          offer.inStock ?? true,
          offer.currency ?? "TRY",
          JSON.stringify(offer.stockState ? { stock_state: offer.stockState } : {}),
        ],
      );
      for (const variant of offer.variants ?? []) {
        await client.query(
          `INSERT INTO offer_variant (offer_id, external_id, size_label, size_norm, in_stock,
                                      price_override)
           VALUES ($1, $2, $3, $3, TRUE, $4)`,
          [row.rows[0].id, `${key}-${variant.label}-${suffix}`, variant.label, variant.price],
        );
      }
    }
    return id;
  });
}

async function link(anchor: string, keys: string[]) {
  await withOwnerClient(async (client) => {
    for (const [index, key] of keys.entries()) {
      await client.query(
        `INSERT INTO similarity_edge (product_a, product_b, kind, score)
         VALUES ($1, $2, 'visual', $3)`,
        [ids[anchor], ids[key], 0.99 - index * 0.01],
      );
    }
  });
}

const found = async (anchor: string) =>
  (await findCheaperAlternatives(db, ids[anchor] as number)).map((item) => item.productId);

beforeAll(async () => {
  db = getTestDb();
  merchantId = await withOwnerClient(async (client) => {
    const row = await client.query(
      `INSERT INTO merchant (slug, name, domain, source_type)
       VALUES ($1, 'Uygun Test', $2, 'xml_feed') RETURNING id`,
      [suffix, `${suffix}.example.test`],
    );
    return Number(row.rows[0].id);
  });
  await addProduct("anchor", "Serum 30 ml", [{ price: 50_000 }, { price: 60_000 }]);
  await addProduct("cheaper", "Serum B 30 ml", [{ price: 40_000 }]);
  await addProduct("pricier", "Serum C 30 ml", [{ price: 70_000 }]);
  await addProduct("same", "Serum D 30 ml", [{ price: 50_000 }]);
  await addProduct("shipping", "Serum E 30 ml", [{ price: 49_000, shipping: 5_000 }]);
  await addProduct("soldout", "Serum F 30 ml", [{ price: 10_000, inStock: false }]);
  await addProduct("foreign", "Serum G 30 ml", [{ price: 100, currency: "USD" }]);
  await addProduct("size", "Serum H 100 ml", [{ price: 30_000 }]);
  await addProduct("pack", "Serum I 3'lü 30 ml", [{ price: 30_000 }]);
  await addProduct("variant", "Serum J", [
    {
      price: 20_000,
      variants: [
        { label: "s", price: 20_000 },
        { label: "m", price: 90_000 },
      ],
    },
  ]);
  await addProduct("unknown", "Serum K 30 ml", [
    { price: 45_000, inStock: false, stockState: "unknown" },
  ]);
  await link("anchor", [
    "pricier",
    "same",
    "shipping",
    "soldout",
    "foreign",
    "size",
    "pack",
    "variant",
    "cheaper",
    "unknown",
  ]);
  await link("cheaper", ["pricier"]);
});

afterAll(async () => {
  await withOwnerClient(async (client) => {
    await client.query("DELETE FROM similarity_edge WHERE product_a = ANY($1)", [productIds]);
    await client.query(
      "DELETE FROM offer_variant WHERE offer_id IN (SELECT id FROM offer WHERE merchant_id = $1)",
      [merchantId],
    );
    await client.query("DELETE FROM offer WHERE merchant_id = $1", [merchantId]);
    await client.query("DELETE FROM product WHERE id = ANY($1)", [productIds]);
    await client.query("DELETE FROM merchant WHERE id = $1", [merchantId]);
  });
});

describe("findCheaperAlternatives (karar 0366)", () => {
  it("keeps only verifiably cheaper, comparable and purchasable products", async () => {
    expect(await found("anchor")).toEqual([ids.cheaper, ids.unknown]);
  });

  it("shows the compared price on the card", async () => {
    const [first] = await findCheaperAlternatives(db, ids.anchor as number);
    expect(first?.minPrice).toBe(40_000);
    expect(first?.foreignPrice).toBeUndefined();
  });

  it("returns nothing when no candidate is cheaper, so the page hides the section", async () => {
    expect(await found("cheaper")).toEqual([]);
  });
});
