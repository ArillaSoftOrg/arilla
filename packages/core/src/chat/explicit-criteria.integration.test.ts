/** Karar 0346: gercek Postgres ve gercek arama hatti; model yok. Nitelik kanitlanmadan urun gosterilmez. */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LexiconEntry } from "../search/lexicon.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import type { SearchIntent } from "./contract.ts";
import { emptyIntent } from "./intent.ts";
import { searchByIntent } from "./search-adapter.ts";

const run = `ec${Date.now().toString(36)}`;
const LEXICON: LexiconEntry[] = [
  { kind: "color", surface: "sarı", normalized: "yellow", weight: 1 },
];
const PRODUCTS: { title: string; color: string | null; price: number }[] = [
  { title: "Vorxal Bandı 5 kg Beyaz", color: "white", price: 29_000 },
  { title: "Vorxal Bandı Sarı", color: "yellow", price: 31_000 },
  { title: "Vorxal Bandı Halka Loop", color: "yellow", price: 35_000 },
  { title: "Vorxal Bandı Loop Premium", color: "yellow", price: 900_000 },
  { title: "Zyrtal Runner Koşu Ayakkabısı Black", color: null, price: 200_000 },
  { title: "Zyrtal Runner Koşu Ayakkabısı White", color: null, price: 200_000 },
  { title: "Markasız Koşu Ayakkabısı Siyah", color: null, price: 100_000 },
  { title: "Tealight Mum 100 Adet", color: null, price: 5_000 },
];
let db: Database;
const ids: number[] = [];
let merchantId = 0;

beforeAll(async () => {
  db = getTestDb();
  await withOwnerClient(async (c) => {
    merchantId = Number(
      (
        await c.query(
          `INSERT INTO merchant (slug, name, domain, source_type, trust_score)
           VALUES ($1, 'Mağaza', $2, 'xml_feed', 80) RETURNING id`,
          [run, `${run}.test`],
        )
      ).rows[0].id,
    );
    for (const [i, p] of PRODUCTS.entries()) {
      const key = `${run}-${i}`;
      const id = Number(
        (
          await c.query(
            "INSERT INTO product (slug, title, color, min_price, offer_count) VALUES ($1, $2, $3, $4, 1) RETURNING id",
            [key, p.title, p.color, p.price],
          )
        ).rows[0].id,
      );
      ids.push(id);
      await c.query(
        `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, in_stock)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
        [merchantId, id, key, `https://${key}.test/u`, p.title, p.price],
      );
    }
  });
});

afterAll(async () => {
  await withOwnerClient(async (c) => {
    await c.query("DELETE FROM offer WHERE merchant_id = $1", [merchantId]);
    await c.query("DELETE FROM product WHERE id = ANY($1)", [ids]);
    await c.query("DELETE FROM merchant WHERE id = $1", [merchantId]);
  });
});

const titles = async (intent: Partial<SearchIntent> & { query: string }) => {
  const res = await searchByIntent(
    db,
    { ...emptyIntent(intent.query), ...intent },
    { lexicon: LEXICON },
  );
  return { titles: res.outcome.items.map((i) => i.title).sort(), outcome: res.outcome };
};

describe("explicit criteria in the chat search (decision 0346)", () => {
  it("finds the product whose color is proven by the catalog, not by the title", async () => {
    const res = await titles({
      query: "sarı vorxal bandı loop",
      attributes: { form: "loop" },
      priceMax: 1000,
    });
    // Butce korunur (Premium 9.000 TL), beyaz ve loop olmayan bantlar gosterilmez.
    expect(res.titles).toEqual(["Vorxal Bandı Halka Loop"]);
  });

  it("an exact-stage result must prove brand and color too, across languages", async () => {
    const res = await titles({
      query: "siyah Zyrtal koşu ayakkabısı",
      brand: "Zyrtal",
      colors: ["siyah"],
    });
    expect(res.titles).toEqual(["Zyrtal Runner Koşu Ayakkabısı Black"]);
  });

  it("shows nothing when no product proves the attribute", async () => {
    const res = await titles({
      query: "sarı vorxal bandı kadife",
      attributes: { malzeme: "kadife" },
    });
    expect(res.titles).toEqual([]);
    expect(res.outcome.mode).toBe("empty");
    expect(res.outcome.trace.truncated).toBe(false);
  });
});
