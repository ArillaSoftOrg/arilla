/**
 * Karar 0353: "mobilya" gibi bolum sorgusunda kanit kategoridir. Kelimeyi basliginda ya da marka adinda
 * tasiyan urun, kelime gecmese de bolumun icinde olan urunun arkasina iner; hicbiri elenmez.
 */
import type { Database } from "@arilla/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { invalidateLexiconCache } from "./lexicon-cache.ts";
import { search } from "./search.ts";
import { resetTaxonomyCache } from "./type-fit-profile.ts";
import type { QueryObject } from "./types.ts";

const tag = `zxqdep${Date.now().toString(36).replace(/[0-9]/g, "k")}`;

const query = (text: string, sort: QueryObject["sort"] = "balanced"): QueryObject => ({
  intent: "browse",
  anchor: null,
  text,
  filters: {},
  style_tags: [],
  sort,
  unparsed: text,
  confidence: 1,
});

describe("bolum sorgusu", () => {
  let db: Database;
  const products: number[] = [];
  const categories: number[] = [];
  let merchantId = 0;
  let brandId = 0;
  let inside = 0;
  let branded = 0;
  let sibling = 0;
  let wordless = 0;

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const category = async (path: string, name: string) => {
        const row = await client.query(
          "INSERT INTO category (path, slug, name) VALUES ($1, $1, $2) RETURNING id",
          [path, name],
        );
        categories.push(Number(row.rows[0].id));
        return Number(row.rows[0].id);
      };
      // Kok ad kelimeyi tasir ("Ev & <bolum>"); bolum onun altindaki dugumdur.
      await category(tag, `Ev & ${tag}`);
      await category(`${tag}/bolum`, tag);
      const leaf = await category(`${tag}/bolum/yaprak`, "Yaprak Dugum");
      const cleaning = await category(`${tag}/temizlik`, "Temizlik Dugumu");
      // Ikinci agac: kok adinda da baslikta da kelime yok, urun yalniz kategorisiyle bulunur.
      await category(`${tag}-b`, "Baska Kok");
      await category(`${tag}-b/bolum`, tag);
      const second = await category(`${tag}-b/bolum/yaprak`, "Yaprak Dugum");
      const m = await client.query(
        `INSERT INTO merchant (slug, name, domain, source_type)
         VALUES ($1, 'Bolum Testi', $2, 'xml_feed') RETURNING id`,
        [tag, `${tag}.example.test`],
      );
      merchantId = Number(m.rows[0].id);
      const b = await client.query(
        "INSERT INTO brand (slug, name, name_norm) VALUES ($1, $2, $3) RETURNING id",
        [tag, `Sule ${tag}`, `sule ${tag}`],
      );
      brandId = Number(b.rows[0].id);
      const add = async (
        title: string,
        categoryId: number | null,
        brand: number | null,
        percentile: number,
      ) => {
        const key = `${tag}-${products.length}`;
        const p = await client.query(
          `INSERT INTO product (slug, title, category_id, brand_id, min_price, max_price, offer_count, in_stock_count)
           VALUES ($1, $2, $3, $4, 10000, 10000, 1, 1) RETURNING id`,
          [key, title, categoryId, brand],
        );
        const id = Number(p.rows[0].id);
        products.push(id);
        await client.query(
          `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, is_active, in_stock)
           VALUES ($1, $2, $3, $4, $5, 10000, TRUE, TRUE)`,
          [merchantId, id, key, `https://${tag}.example.test/${key}`, title],
        );
        await client.query(
          `INSERT INTO product_price_stats (product_id, current_percentile, list_price_inflated)
           VALUES ($1, $2, FALSE)`,
          [id, percentile],
        );
        return id;
      };
      // Bolumdeki urun en kotu fiyat yuzdeliginde: one gecmesi yalniz kategoridendir.
      inside = await add("Ucku Kosebasi", leaf, null, 90);
      branded = await add("Rosalie Abiye", null, brandId, 1);
      sibling = await add("Islak Havlu", cleaning, null, 2);
      wordless = await add("Triko Hirka", second, null, 95);
    });
    resetTaxonomyCache();
    invalidateLexiconCache(db);
  });

  afterEach(() => vi.unstubAllEnvs());

  afterAll(async () => {
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM product_price_stats WHERE product_id = ANY($1)", [products]);
      await client.query("DELETE FROM offer WHERE product_id = ANY($1)", [products]);
      await client.query("DELETE FROM product WHERE id = ANY($1)", [products]);
      await client.query("DELETE FROM brand WHERE id = $1", [brandId]);
      await client.query("DELETE FROM merchant WHERE id = $1", [merchantId]);
      await client.query("DELETE FROM category WHERE id = ANY($1)", [categories]);
    });
    resetTaxonomyCache();
  });

  const order = async (sort?: QueryObject["sort"]) =>
    (await search(db, query(tag, sort), { limit: 20 })).items.map((item) => item.productId);

  it.each(["balanced", "best_match", "lowest_price", "best_deal"] as const)(
    "%s: bolumdeki urun onde, marka adi ve komsu dal arkada ama listede",
    async (sort) => {
      const got = await order(sort);
      expect(got.slice(0, 2).sort()).toEqual([inside, wordless].sort());
      expect(got.slice(2).sort()).toEqual([branded, sibling].sort());
    },
  );

  // Uretim hatasi (30 Aralik 2026): "mobilya" netlestirmede alan filtresine donusur ve arama metni bosalir;
  // bolum urunleri genis kategorinin rastgele aday kumesine girmiyordu.
  it("bos arama metninde de bolum urunu adaylarda ve ondedir", async () => {
    const late = await withOwnerClient(async (client) => {
      const fill = await client.query(
        `WITH p AS (
           INSERT INTO product (slug, title, category_id, min_price, max_price, offer_count, in_stock_count)
           SELECT $1 || '-dolgu-' || g, 'Dolgu ' || g, $2, 10000, 10000, 1, 1
             FROM generate_series(1, 1200) g RETURNING id, slug)
         INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, is_active, in_stock)
         SELECT $3, p.id, p.slug, 'https://dolgu.example.test/' || p.slug, 'Dolgu', 10000, TRUE, TRUE FROM p
         RETURNING product_id`,
        [tag, categories.at(0), merchantId],
      );
      products.push(...fill.rows.map((row) => Number(row.product_id)));
      const p = await client.query(
        `INSERT INTO product (slug, title, category_id, min_price, max_price, offer_count, in_stock_count)
         VALUES ($1, 'Sonradan Eklenen', $2, 10000, 10000, 1, 1) RETURNING id`,
        [`${tag}-son`, categories.at(2)],
      );
      const id = Number(p.rows[0].id);
      products.push(id);
      await client.query(
        `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, is_active, in_stock)
         VALUES ($1, $2, $3, $4, 'Sonradan Eklenen', 10000, TRUE, TRUE)`,
        [merchantId, id, `${tag}-son`, `https://dolgu.example.test/${tag}-son`],
      );
      return id;
    });
    const result = await search(
      db,
      { ...query(tag), unparsed: "", filters: { category_path: tag } },
      { limit: 20 },
    );
    const got = result.items.map((item) => item.productId);
    expect(got.slice(0, 2).sort()).toEqual([inside, late].sort());
  });

  it("SEARCH_TYPE_FIT=off eski davranisa doner", async () => {
    vi.stubEnv("SEARCH_TYPE_FIT", "off");
    const got = await order();
    expect(got).not.toContain(wordless);
    expect(got[0]).toBe(branded);
  });
});
