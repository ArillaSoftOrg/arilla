/** Fotografta taninan urunun katalog kayitlari (karar 0340): gercek PostgreSQL, model yok. */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { refreshProductAggregates } from "../product/refresh-aggregates.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import type { SearchIntent } from "./contract.ts";
import { findExactProducts } from "./exact-product-search.ts";
import { emptyIntent } from "./intent.ts";
import { searchByIntent } from "./search-adapter.ts";

const run = `xp${Date.now().toString(36)}`;
const exactQuery = `Zorvex ${run} Force 1`;

describe("taninan urun aramasi (baslik indeksi)", () => {
  let db: Database;
  let merchant = 0;
  const ids: number[] = [];

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const m = await client.query(
        `INSERT INTO merchant (slug, name, domain, source_type, is_active, trust_score)
         VALUES ($1, $1, $2, 'xml_feed', TRUE, 80) RETURNING id`,
        [run, `${run}.example.test`],
      );
      merchant = Number(m.rows[0].id);
      const rows: [string, number][] = [
        [`Zorvex ${run} Force 1 '07 Spor Ayakkabı Beyaz`, 200000],
        [`Zorvex ${run} Force 1 '07 Spor Ayakkabı Pembe Yeşil`, 600000],
        [`Zorvex ${run} Force 12 Spor Ayakkabı`, 300000],
        [`Zorvex ${run} Force 1 Uyumlu Telefon Kılıfı`, 10000],
        [`Başka ${run} Spor Ayakkabı Pembe`, 150000],
      ];
      for (const [i, [title, price]] of rows.entries()) {
        const p = await client.query(
          "INSERT INTO product (slug, title) VALUES ($1, $2) RETURNING id",
          [`${run}-${i}`, title],
        );
        const id = Number(p.rows[0].id);
        ids.push(id);
        await client.query(
          `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw,
                              current_price, currency, is_active, in_stock)
           VALUES ($1, $2, $3, $4, $5, $6, 'TRY', TRUE, TRUE)`,
          [merchant, id, `${run}-${i}`, `https://${run}.example.test/${i}`, title, price],
        );
      }
    });
    await refreshProductAggregates(db, { productIds: ids });
  });

  afterAll(async () => {
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM offer WHERE product_id = ANY($1)", [ids]);
      await client.query("DELETE FROM product WHERE id = ANY($1)", [ids]);
      await client.query("DELETE FROM merchant WHERE id = $1", [merchant]);
    });
  });

  it("tum sozcukleri tasiyan urunler gelir; renk once, aksesuar ve baska model yok", async () => {
    const items = await findExactProducts(db, exactQuery, {
      rankQuery: "pembe yeşil spor ayakkabı",
      filters: {},
    });
    expect(items.map((item) => item.productId)).toEqual([ids[1], ids[0]]);
  });

  it("fiyat kosulu tam urun kademesine de uygulanir", async () => {
    const items = await findExactProducts(db, exactQuery, {
      rankQuery: "pembe",
      filters: { price_max: 250000 },
    });
    expect(items.map((item) => item.productId)).toEqual([ids[0]]);
  });

  it("sohbet aramasinda taninan urun benzerlerin onunde durur", async () => {
    const intent: SearchIntent = {
      ...emptyIntent(`pembe ${run} spor ayakkabı`),
      exactQuery,
    };
    const result = await searchByIntent(db, intent, { semantic: false });
    const got = result.outcome.items.map((item) => item.productId);
    expect(got.slice(0, 2)).toEqual([ids[1], ids[0]]);
    expect(got).toContain(ids[4]);
    expect(new Set(got).size).toBe(got.length);
    expect(result.outcome.mode).toBe("results");
  });
});
