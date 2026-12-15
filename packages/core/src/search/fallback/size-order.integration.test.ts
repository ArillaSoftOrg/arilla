/**
 * Karar 0305: ekran olcusu ("55 inc") model hatti degildir. Sirali sonuc, saglayicinin siralamasini
 * "Ultra Hd" gibi surum eki cezasiyla bozmaz. Aday penceresi dolu (yuzlerce ayni olcude parca) iken
 * gercek urunler listenin basinda kalir. Uretimde olculen hata: 6 gercek 55 inc televizyon, sirali
 * listede 85. ve 89. siraya dusuyordu.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../../test-db.ts";
import { peekQuery } from "../query-resolution.ts";
import { createSeedAliasSource } from "./aliases.ts";
import { searchWithFallback } from "./pipeline.ts";
import { createPostgresSearchProvider } from "./postgres-provider.ts";

const run = `so${Date.now()
  .toString(36)
  .replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)] ?? "x")}`;
const HEAD = `${run}ekran`;
const REAL = 3;
const PARTS = 120;
let db: Database;

beforeAll(async () => {
  db = getTestDb();
  await withOwnerClient(async (c) => {
    const merchantId = Number(
      (await c.query("SELECT id FROM merchant ORDER BY id LIMIT 1")).rows[0].id,
    );
    const add = async (slug: string, title: string) => {
      const r = await c.query(
        "INSERT INTO product (slug, title, offer_count, in_stock_count, min_price) VALUES ($1, $2, 1, 1, 100000) RETURNING id",
        [slug, title],
      );
      await c.query(
        `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, currency, is_active, in_stock)
         VALUES ($1, $2, $3, $4, $3, 100000, 'TRY', TRUE, TRUE)`,
        [merchantId, r.rows[0].id, slug, `https://so.example.test/${slug}`],
      );
    };
    // Gercek urunler once eklenir (esit skorda saglayici sirasi kimlige gore).
    for (let i = 0; i < REAL; i++)
      await add(`${run}-real-${i}`, `Marka ${i} 55U94${i} 55'' 4K Ultra Hd LED ${HEAD}`);
    for (let i = 0; i < PARTS; i++)
      await add(`${run}-part-${i}`, `LED ${HEAD} backlight strip 55 inch ${i}`);
  });
});

afterAll(async () => {
  await withOwnerClient(async (c) => {
    await c.query("DELETE FROM offer WHERE external_id LIKE $1", [`${run}%`]);
    await c.query("DELETE FROM product WHERE slug LIKE $1", [`${run}%`]);
  });
});

describe("size measure is not a model line (decision 0305)", () => {
  it("keeps the real products ahead of same-size parts when the candidate window is full", async () => {
    const { parsed } = await peekQuery(db, `55 inç ${HEAD}`);
    const outcome = await searchWithFallback(
      createPostgresSearchProvider(db, { statementTimeoutMs: 15_000 }),
      { parsed: { ...parsed, sort: "balanced" }, sort: "balanced", page: 1, pageSize: 200 },
      { aliases: createSeedAliasSource() },
    );
    const titles = outcome.items.map((item) => item.title);
    expect(titles.length).toBeGreaterThanOrEqual(90);
    const firstReal = titles.slice(0, REAL).filter((t) => t.includes("55U94")).length;
    expect(firstReal).toBe(REAL);
  });
});
