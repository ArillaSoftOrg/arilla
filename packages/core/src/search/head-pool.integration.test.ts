/**
 * Bas isim aday havuzu (karar 0236) — gercek yerel Postgres. Kurucu istek yolunun anahtarini bulur,
 * bayrak acikken arama havuzu okur, bayat havuzda trigram dalina doner, bayrak kapaliyken okumaz.
 */
import type { Database } from "@arilla/db";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { createSeedAliasSource } from "./fallback/aliases.ts";
import { searchWithFallback } from "./fallback/pipeline.ts";
import { createPostgresSearchProvider } from "./fallback/postgres-provider.ts";
import { buildHeadPool, headPoolSlotsFor } from "./head-pool.ts";
import { peekQuery } from "./query-resolution.ts";
import { resetHeadPoolFreshCache } from "./text-match.ts";

const run = `hp${Date.now()
  .toString(36)
  .replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)] ?? "x")}`;
const HEAD = `${run}zebra`;
let db: Database;
let merchantId = 0;
const productIds: number[] = [];

async function search(term: string) {
  const { parsed } = await peekQuery(db, term);
  const outcome = await searchWithFallback(
    createPostgresSearchProvider(db, { statementTimeoutMs: 15_000 }),
    { parsed: { ...parsed, sort: "balanced" }, sort: "balanced", page: 1, pageSize: 50 },
    { aliases: createSeedAliasSource() },
  );
  return outcome.items.map((item) => item.productId);
}

beforeAll(async () => {
  db = getTestDb();
  await withOwnerClient(async (c) => {
    merchantId = Number((await c.query("SELECT id FROM merchant ORDER BY id LIMIT 1")).rows[0].id);
    for (let i = 0; i < 12; i++) {
      const r = await c.query(
        "INSERT INTO product (slug, title, offer_count, in_stock_count, min_price) VALUES ($1, $2, 1, $3, 100000) RETURNING id",
        [`${run}-${i}`, `${HEAD} model ${i}`, i % 3],
      );
      const id = Number(r.rows[0].id);
      productIds.push(id);
      await c.query(
        `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, currency, is_active, in_stock)
         VALUES ($1, $2, $3, $4, $3, 100000, 'TRY', TRUE, TRUE)`,
        [merchantId, id, `${run}-${i}`, `https://hp.example.test/${run}-${i}`],
      );
    }
  });
});

afterEach(() => {
  delete process.env.SEARCH_HEAD_POOL;
});

afterAll(async () => {
  await withOwnerClient(async (c) => {
    await c.query("DELETE FROM search_head_pool_key WHERE term LIKE $1", [`${run}%`]);
    await c.query("DELETE FROM offer WHERE external_id LIKE $1", [`${run}%`]);
    await c.query("DELETE FROM product WHERE slug LIKE $1", [`${run}%`]);
  });
});

describe("head pool (decision 0236)", () => {
  it("captures the request path's own slot and reads a fresh pool only when the flag is on", async () => {
    const slot = (await headPoolSlotsFor(db, HEAD))[0];
    expect(slot).toBeDefined();
    if (!slot) return;
    // Havuz bilerek kucuk: okundugu, sonuc sayisinin havuz boyutuna inmesinden anlasilir.
    const built = await buildHeadPool(db, HEAD, slot, { size: 3 });
    expect(built.sizeTry).toBe(3);

    expect((await search(HEAD)).length).toBe(12);
    process.env.SEARCH_HEAD_POOL = "on";
    resetHeadPoolFreshCache();
    const pooled = await search(HEAD);
    expect(pooled.length).toBe(3);
    // Kalite sirasi: stokta magazasi en cok olan urunler havuzda.
    const inStock = await withOwnerClient(async (c) =>
      (await c.query("SELECT in_stock_count FROM product WHERE id = ANY($1)", [pooled])).rows.map(
        (r) => Number(r.in_stock_count),
      ),
    );
    expect(inStock.every((n) => n === 2)).toBe(true);
  });

  it("adds pool candidates to a qualified head noun without losing any strict match", async () => {
    const slot = (await headPoolSlotsFor(db, HEAD))[0];
    if (!slot) throw new Error("no slot");
    await buildHeadPool(db, HEAD, slot, { size: 3 });
    const qualified = `model ${HEAD}`;
    const off = await search(qualified);
    expect(off.length).toBe(12);
    process.env.SEARCH_HEAD_POOL = "on";
    resetHeadPoolFreshCache();
    const on = await search(qualified);
    expect([...on].sort()).toEqual([...off].sort());
  });

  it("falls back to the trigram branch when the pool is stale", async () => {
    await withOwnerClient((c) =>
      c.query(
        "UPDATE search_head_pool_key SET built_at = now() - interval '4 days' WHERE term = $1",
        [HEAD],
      ),
    );
    process.env.SEARCH_HEAD_POOL = "on";
    resetHeadPoolFreshCache();
    expect((await search(HEAD)).length).toBe(12);
  });

  it("leaves a query without a pool untouched when the flag is on", async () => {
    process.env.SEARCH_HEAD_POOL = "on";
    resetHeadPoolFreshCache();
    // Havuzu olmayan tek slotlu terim: trigram dali aynen calisir, sonuc bayrak kapaliyla ayni.
    const on = await search(`${HEAD}x`);
    delete process.env.SEARCH_HEAD_POOL;
    expect(await search(`${HEAD}x`)).toEqual(on);
  });
});
