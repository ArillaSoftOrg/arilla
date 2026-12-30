/**
 * Ürün sayfasının kategori izi (karar 0372): ürünün kategorisinden köke, adlar kökten
 * yaprağa. Yalnızca metindir; kategori sayfası olmadığı için bağlantı üretilmez.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";

export async function getCategoryTrail(db: Database, productId: number): Promise<string[]> {
  const result = await db.execute<{ name: string }>(sql`
    WITH RECURSIVE trail AS (
      SELECT c.id, c.name, c.parent_id, 1 AS depth
        FROM product p JOIN category c ON c.id = p.category_id
       WHERE p.id = ${productId}
      UNION ALL
      SELECT c.id, c.name, c.parent_id, t.depth + 1
        FROM trail t JOIN category c ON c.id = t.parent_id
       WHERE t.depth < 8
    )
    SELECT name FROM trail ORDER BY depth DESC
  `);
  return result.rows.map((row) => row.name);
}
