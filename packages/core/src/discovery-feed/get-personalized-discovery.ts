/**
 * `/kesfet` "Senin için" bölümü (karar 0259). İstek yolunda yalnızca okuma:
 * model çağrısı yok (kural 1), benzerlik hesabı yok (kural 2).
 *
 * İlgi sinyali kullanıcının kendi rızalı `user_activity_event` kayıtlarıdır
 * (son 90 gün): bakılan ürün, mağazaya çıkış ve aranan metin. Analitik rızası
 * yoksa olay hiç yazılmamıştır; sinyal boş döner ve bölüm gösterilmez.
 * Sorgu metni yalnızca kategori adıyla eşlenir; metin başka yere yazılmaz.
 *
 * Seçim günlük deterministiktir (aynı gün aynı kullanıcı aynı listeyi görür),
 * ilgi kategorileri arasında dönüşümlüdür ve kullanıcının zaten baktığı
 * ürünleri tekrar göstermez.
 */

import { category, type Database } from "@arilla/db";
import { inArray, sql } from "drizzle-orm";
import { offerVerifiedSql, productHasVerifiableOfferSql } from "../offers/freshness.ts";
import { withStartingFrom } from "../product/get-price-comparison.ts";
import type { HomepageProduct } from "./get-homepage-products.ts";

export const PERSONAL_INTEREST_CATEGORY_LIMIT = 4;
export const PERSONAL_SIGNAL_WINDOW_DAYS = 90;
const RECENT_QUERY_LIMIT = 10;
const PER_CATEGORY_CANDIDATES = 150;
/** Kişisel akış en çok bu kadar ürün döndürür (karar 0371: Keşfet ızgarasının yedekleri dahil). */
const MAX_LIMIT = 40;

export interface PersonalSignalOptions {
  /**
   * Hesabın "Son baktıkların" kaydı da sinyal sayılır (karar 0350). Bu kayıt yalnız
   * `browsing_history` rızasıyla yazılır; çağıran, rızanın hâlâ açık olduğunu denetler.
   */
  includeHistory?: boolean;
}

/** Kullanıcının en güçlü ilgi kategorileri (kimlikler). Sinyal yoksa boş. */
export async function getInterestCategoryIds(
  db: Database,
  userId: number,
  options: PersonalSignalOptions = {},
): Promise<number[]> {
  if (!Number.isInteger(userId)) return [];
  const result = await db.execute<{ cid: string }>(sql`
    WITH sig AS (
      SELECT p.category_id AS cid,
             CASE e.kind WHEN 'merchant_exit' THEN 3 ELSE 1 END AS w
        FROM user_activity_event e
        LEFT JOIN offer eo ON eo.id = e.offer_id
        JOIN product p ON p.id = COALESCE(e.product_id, eo.product_id)
       WHERE e.user_id = ${userId}
         AND e.kind IN ('product_viewed', 'merchant_exit')
         AND e.created_at > now() - make_interval(days => ${PERSONAL_SIGNAL_WINDOW_DAYS})
         AND p.category_id IS NOT NULL
      UNION ALL
      ${
        options.includeHistory
          ? sql`SELECT p.category_id AS cid, 1 AS w
        FROM product_view v
        JOIN product p ON p.id = v.product_id
       WHERE v.user_id = ${userId}
         AND v.viewed_at > now() - make_interval(days => ${PERSONAL_SIGNAL_WINDOW_DAYS})
         AND p.category_id IS NOT NULL
      UNION ALL`
          : sql``
      }
      SELECT c.id AS cid, 2 AS w
        FROM (
          SELECT DISTINCT query_norm FROM (
            SELECT query_norm
              FROM user_activity_event
             WHERE user_id = ${userId}
               AND kind = 'search_submitted'
               AND query_norm IS NOT NULL
               AND created_at > now() - make_interval(days => ${PERSONAL_SIGNAL_WINDOW_DAYS})
             ORDER BY created_at DESC
             LIMIT ${RECENT_QUERY_LIMIT}
          ) recent
        ) q
        JOIN category c
          ON length(c.name) >= 3 AND position(lower(c.name) IN q.query_norm) > 0
    )
    SELECT s.cid
      FROM sig s
      JOIN category c ON c.id = s.cid
     WHERE c.is_discoverable IS DISTINCT FROM FALSE
     GROUP BY s.cid
     ORDER BY sum(s.w) DESC, s.cid
     LIMIT ${PERSONAL_INTEREST_CATEGORY_LIMIT}
  `);
  return result.rows.map((row) => Number(row.cid));
}

/** İlgi kategorilerinin adları, güçlüden zayıfa. */
export async function listInterestCategories(
  db: Database,
  userId: number,
  options: PersonalSignalOptions = {},
): Promise<string[]> {
  const ids = await getInterestCategoryIds(db, userId, options);
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: category.id, name: category.name })
    .from(category)
    .where(inArray(category.id, ids));
  const names = new Map(rows.map((row) => [row.id, row.name]));
  return ids.flatMap((id) => names.get(id) ?? []);
}

export async function getPersonalizedDiscovery(
  db: Database,
  userId: number,
  day: string,
  limit = 12,
  options: PersonalSignalOptions = {},
): Promise<HomepageProduct[]> {
  const count = Math.max(1, Math.min(MAX_LIMIT, Math.floor(limit)));
  const categoryIds = await getInterestCategoryIds(db, userId, options);
  if (categoryIds.length === 0) return [];
  const categoryList = sql.join(
    categoryIds.map((id) => sql`${id}`),
    sql`, `,
  );

  const result = await db.execute<{
    id: string;
    slug: string;
    title: string;
    primary_image_url: string;
    min_price: string;
    offer_count: number;
  }>(sql`
    WITH candidates AS MATERIALIZED (
      SELECT cand.*
        FROM unnest(ARRAY[${categoryList}]::bigint[]) AS cid
        CROSS JOIN LATERAL (
          SELECT p.id, p.slug, p.title, p.primary_image_url, p.min_price,
                 p.offer_count, p.category_id
            FROM product p
           WHERE p.category_id = cid
             AND p.min_price > 0 AND p.publication_state = 'published'
             AND p.offer_count > 0 AND p.primary_image_url IS NOT NULL
             AND ${productHasVerifiableOfferSql("p")}
             AND NOT EXISTS (
               SELECT 1 FROM user_activity_event e
                LEFT JOIN offer eo ON eo.id = e.offer_id
                WHERE e.user_id = ${userId}
                  AND COALESCE(e.product_id, eo.product_id) = p.id
                  AND e.kind IN ('product_viewed', 'merchant_exit')
             )
             ${
               options.includeHistory
                 ? sql`AND NOT EXISTS (
               SELECT 1 FROM product_view v WHERE v.user_id = ${userId} AND v.product_id = p.id
             )`
                 : sql``
}
             AND EXISTS (
               SELECT 1 FROM offer o JOIN merchant m ON m.id = o.merchant_id
                WHERE o.product_id = p.id AND o.is_active AND m.is_active
                  AND o.currency = 'TRY' AND o.current_price > 0 AND o.in_stock
             )
           ORDER BY p.min_price ASC, p.id ASC
           LIMIT ${PER_CATEGORY_CANDIDATES}
        ) cand
    ), ranked AS (
      SELECT c.*, md5(c.id::text || ${day} || ${userId}::text) AS daily_order,
             row_number() OVER (
               PARTITION BY c.category_id ORDER BY md5(c.id::text || ${day} || ${userId}::text)
             ) AS category_rank
        FROM candidates c
    ), chosen AS (
      SELECT * FROM ranked ORDER BY category_rank, daily_order LIMIT ${count}
    )
    SELECT p.id, p.slug, p.title, p.primary_image_url, bo.current_price AS min_price, p.offer_count
      FROM chosen p
      JOIN LATERAL (
        SELECT o.current_price FROM offer o JOIN merchant m ON m.id = o.merchant_id
         WHERE o.product_id = p.id AND o.is_active AND m.is_active
           AND o.currency = 'TRY' AND o.current_price > 0 AND o.in_stock
           AND ${offerVerifiedSql("o")}
         ORDER BY offer_stock_tier(o.in_stock, o.attributes_raw->>'stock_state'),
               offer_total(o.current_price, o.shipping_cost, o.free_shipping_threshold),
               m.trust_score DESC, o.id LIMIT 1
      ) bo ON TRUE
     ORDER BY p.category_rank, p.daily_order
  `);
  return withStartingFrom(
    db,
    result.rows.map((row) => ({
      productId: Number(row.id),
      slug: row.slug,
      title: row.title,
      primaryImageUrl: row.primary_image_url,
      minPrice: Number(row.min_price),
      offerCount: Number(row.offer_count),
    })),
  );
}
