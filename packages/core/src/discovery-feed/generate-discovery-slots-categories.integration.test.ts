/** Karar 0257: curated havuz kategoriler arasinda donusumlu dagitilir. */
import type { Database } from "@arilla/db";
import { drizzle } from "drizzle-orm/node-postgres";
import { expect, it } from "vitest";
import { withOwnerClient } from "../test-db.ts";
import { generateDiscoverySlots } from "./generate-discovery-slots.ts";

it("ilk slotlar farkli kategorilerden gelir (tek kategori blogu olusmaz)", async () => {
  await withOwnerClient(async (client) => {
    await client.query("BEGIN");
    try {
      const key = `slotcat-${Date.now()}`;
      // Ardisik urun kimlikleri tek kategoriye aitken eski siralama bunu kirardi.
      const cats = await client.query(
        `INSERT INTO category (slug, name, path) VALUES ($1,'A',$1),($2,'B',$2),($3,'C',$3) RETURNING id`,
        [`${key}-a`, `${key}-b`, `${key}-c`],
      );
      const catIds = cats.rows.map((r) => Number(r.id));
      for (const [ci, categoryId] of catIds.entries()) {
        for (let i = 0; i < 3; i++) {
          const p = await client.query(
            `INSERT INTO product (slug, title, category_id, in_stock_count)
             VALUES ($1,$2,$3,5) RETURNING id`,
            [`${key}-${ci}-${i}`, `t${ci}${i}`, categoryId],
          );
          await client.query("INSERT INTO public_find (product_id, source) VALUES ($1,'curated')", [
            p.rows[0].id,
          ]);
        }
      }
      const db = drizzle(client) as unknown as Database;
      const slotDate = "2102-02-02";
      const result = await generateDiscoverySlots(db, slotDate);
      expect(result.generated).toBe(true);
      const rows = await client.query(
        `SELECT p.category_id FROM discovery_slot s JOIN product p ON p.id = s.product_id
          WHERE s.slot_date = $1 AND p.category_id = ANY($2) ORDER BY s.position`,
        [slotDate, catIds],
      );
      const firstThree = rows.rows.slice(0, 3).map((r) => Number(r.category_id));
      expect(new Set(firstThree).size).toBe(3);
    } finally {
      await client.query("ROLLBACK");
    }
  });
});
