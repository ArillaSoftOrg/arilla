import type { Database } from "@arilla/db";
import { drizzle } from "drizzle-orm/node-postgres";
import { expect, it } from "vitest";
import { withOwnerClient } from "../test-db.ts";
import { getHomeDiscoverFeed } from "./get-home-discover-feed.ts";

it("Keşfet havuzu yalnız izinli kategori + en az 250 TL güncel teklifle gelir", async () => {
  await withOwnerClient(async (client) => {
    await client.query("BEGIN");
    try {
      const key = `hd-${Date.now()}`;
      const merchant = await client.query(
        `INSERT INTO merchant (slug, name, domain, source_type)
         VALUES ($1, 'HD test', $2, 'xml_feed') RETURNING id`,
        [key, `${key}.test`],
      );
      const cats: Record<string, number> = {};
      for (const [name, path] of [
        ["ayakkabi", "moda/ayakkabi/zz-test"],
        ["ic", "moda/kadin-giyim/ic-giyim/zz-test"],
        ["ev", "ev-yasam/mutfak/zz-test"],
        ["parca", "elektronik/bilesen/zz-test"],
      ] as const) {
        const row = await client.query(
          `INSERT INTO category (slug, name, path, is_discoverable) VALUES ($1,$1,$2,true) RETURNING id`,
          [`${key}-${name}`, `${path}-${key}`],
        );
        cats[name] = Number(row.rows[0].id);
      }
      const cases: Array<[string, string, number]> = [
        ["ok", "ayakkabi", 30_000],
        ["ucuz", "ayakkabi", 24_999],
        ["ic", "ic", 50_000],
        ["ev", "ev", 50_000],
        ["parca", "parca", 50_000],
      ];
      const ids: Record<string, number> = {};
      for (const [kind, cat, price] of cases) {
        const row = await client.query(
          `INSERT INTO product
            (slug,title,category_id,publication_state,primary_image_url,min_price,offer_count,
             in_stock_count,source_merchant_id,source_external_id)
           VALUES ($1,$2,$3,'published','https://img.test/x.png',$4,1,1,$5,$6) RETURNING id`,
          [`${key}-${kind}`, `Urun ${kind} ${key}`, cats[cat], price, merchant.rows[0].id, kind],
        );
        ids[kind] = Number(row.rows[0].id);
        await client.query(
          `INSERT INTO offer
            (merchant_id,product_id,external_id,url,title_raw,current_price,in_stock,is_active)
           VALUES ($1,$2,$3,$4,$5,$6,TRUE,TRUE)`,
          [merchant.rows[0].id, ids[kind], kind, `https://${key}.test/${kind}`, kind, price],
        );
      }
      const db = drizzle(client) as unknown as Database;
      const items = await getHomeDiscoverFeed(db, "2026-12-01");
      const mine = items.filter((i) => Object.values(ids).includes(i.productId));
      expect(mine.map((i) => i.productId)).toEqual([ids.ok]);
      expect(items.every((i) => i.minPrice >= 25_000)).toBe(true);
      expect(items).toEqual(await getHomeDiscoverFeed(db, "2026-12-01"));
    } finally {
      await client.query("ROLLBACK");
    }
  });
});
