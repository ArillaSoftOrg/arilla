import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { getHomepageProducts } from "./get-homepage-products.ts";
import { getPersonalizedDiscovery } from "./get-personalized-discovery.ts";

/**
 * Karar 0371: üst sınır 20 → 40. Eski çağrılar (12/20) aynı SQL'i çalıştırır; sınır yalnız `LIMIT`i
 * değiştirdiğinden daha küçük limit, daha büyük limitin ÖNEKİdir (sıralama sabit). Katalog boşsa
 * (temiz CI veritabanı) karşılaştırma boş kümeye indirgenir.
 */
describe("getHomepageProducts / getPersonalizedDiscovery üst sınırı (karar 0371)", () => {
  let db: Database;
  let userId = 0;
  const day = "2102-03-03";
  const timings: string[] = [];

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const user = await client.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
        `cap-${Date.now()}@test.local`,
      ]);
      userId = Number(user.rows[0].id);
      const viewed = await client.query(
        `SELECT DISTINCT ON (category_id) id FROM product
          WHERE category_id IS NOT NULL AND publication_state = 'published' ORDER BY category_id, id LIMIT 4`,
      );
      for (const row of viewed.rows) {
        await client.query(
          "INSERT INTO user_activity_event (user_id, kind, product_id) VALUES ($1,'product_viewed',$2)",
          [userId, row.id],
        );
      }
    });
  });

  afterAll(async () => {
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM user_activity_event WHERE user_id = $1", [userId]);
      await client.query("DELETE FROM app_user WHERE id = $1", [userId]);
    });
    if (process.env.CAP_TIMINGS) process.stderr.write(`${timings.join("\n")}\n`);
  });

  const timed = async <T>(label: string, run: () => Promise<T>): Promise<T> => {
    const start = performance.now();
    const result = await run();
    timings.push(`${label}: ${(performance.now() - start).toFixed(1)} ms`);
    return result;
  };

  it("getHomepageProducts: 20 ve 12 sonuçları 34 sonucunun önekidir; sınır 40", async () => {
    const small = await timed("homepage limit=20", () => getHomepageProducts(db, day, 20));
    const twelve = await getHomepageProducts(db, day, 12);
    const large = await timed("homepage limit=34", () => getHomepageProducts(db, day, 34));
    const ids = (rows: { productId: number }[]) => rows.map((r) => r.productId);
    expect(ids(large).slice(0, small.length)).toEqual(ids(small));
    expect(ids(small).slice(0, twelve.length)).toEqual(ids(twelve));
    expect((await getHomepageProducts(db, day, 1000)).length).toBeLessThanOrEqual(40);
  });

  it("getPersonalizedDiscovery: 12 sonucu 26 sonucunun önekidir; sınır 40", async () => {
    const small = await timed("personal limit=12", () =>
      getPersonalizedDiscovery(db, userId, day, 12),
    );
    const large = await timed("personal limit=26", () =>
      getPersonalizedDiscovery(db, userId, day, 26),
    );
    const ids = (rows: { productId: number }[]) => rows.map((r) => r.productId);
    expect(ids(large).slice(0, small.length)).toEqual(ids(small));
    expect((await getPersonalizedDiscovery(db, userId, day, 1000)).length).toBeLessThanOrEqual(40);
  });
});
