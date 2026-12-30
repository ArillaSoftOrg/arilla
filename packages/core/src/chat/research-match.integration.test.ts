/**
 * Üretim hatası (30 Aralık 2026): "Nike Court Vision benzeri" araştırmasında "Air Jordan 1" adlı
 * oyuncak yapı seti ayakkabı kartı olarak gösterildi. Model adı türü söylemez; tür turdan gelir.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { invalidateLexiconCache } from "../search/lexicon-cache.ts";
import { resetTaxonomyCache } from "../search/type-fit-profile.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { findResearchProducts } from "./research.ts";

describe("araştırma kartlarının ürün türü", () => {
  let db: Database;
  const tag = `zxqmatch${Date.now().toString(36)}`;
  const products: number[] = [];
  const ids: Record<string, number> = {};
  let merchantId = 0;

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const category = async (pattern: string) =>
        Number(
          (
            await client.query("SELECT id FROM category WHERE path ~ $1 ORDER BY path LIMIT 1", [
              pattern,
            ])
          ).rows[0].id,
        );
      const shoes = await category("spor-ayakkabi$");
      const toys = await category("(^|/)oyuncak$");
      const m = await client.query(
        `INSERT INTO merchant (slug, name, domain, source_type)
         VALUES ($1, 'Eşleşme Testi', $2, 'xml_feed') RETURNING id`,
        [tag, `${tag}.example.test`],
      );
      merchantId = Number(m.rows[0].id);
      const add = async (name: string, title: string, categoryId: number | null) => {
        const key = `${tag}-${name}`;
        const p = await client.query(
          `INSERT INTO product (slug, title, category_id, min_price, max_price, offer_count, in_stock_count)
           VALUES ($1, $2, $3, 20000, 20000, 1, 1) RETURNING id`,
          [key, title, categoryId],
        );
        const id = Number(p.rows[0].id);
        products.push(id);
        ids[name] = id;
        await client.query(
          `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, is_active, in_stock)
           VALUES ($1, $2, $3, $4, $5, 20000, TRUE, TRUE)`,
          [merchantId, id, key, `https://${tag}.example.test/${key}`, title],
        );
      };
      await add("toy", "273pcs MOC Zxqmarka Jordan 1 High Creator Model Building Blocks", toys);
      await add("shoe", "Zxqmarka Jordan 1 Low top Basketball Shoes", shoes);
    });
    resetTaxonomyCache();
    invalidateLexiconCache(db);
  });

  afterAll(async () => {
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM offer WHERE product_id = ANY($1)", [products]);
      await client.query("DELETE FROM product WHERE id = ANY($1)", [products]);
      await client.query("DELETE FROM merchant WHERE id = $1", [merchantId]);
    });
    resetTaxonomyCache();
  });

  const found = async (type: string | null) =>
    (await findResearchProducts(db, "Zxqmarka Jordan 1", 5, null, type)).map((p) => p.productId);

  it("aynı adı taşıyan oyuncak, ayakkabı araştırmasında kart olmaz", async () => {
    expect(await found("ayakkabı")).toEqual([ids.shoe]);
    expect(await found("spor ayakkabı")).toEqual([ids.shoe]);
  });

  it("tür bilinmiyorsa ya da tanınmıyorsa eşleşme değişmez", async () => {
    const all = [ids.shoe, ids.toy].sort();
    expect((await found(null)).sort()).toEqual(all);
    expect((await found("zxqbilinmeyen")).sort()).toEqual(all);
  });
});
