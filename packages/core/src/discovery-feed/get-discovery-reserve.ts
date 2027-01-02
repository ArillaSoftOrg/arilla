/**
 * `/kesfet` yedek ürünleri (karar 0371). Günlük `discovery_slot` bölümleri sabit sayıda (12/20) ürün
 * getirir; masonry ızgarasının sütun uçları farklı yükseklikte biter. Yedekler, ızgaranın bu farkı
 * azaltmak için GEREKTİĞİ KADARINI açabilmesi içindir (istemci tarafı, görseli indirilmez); okuma
 * yolunda yalnızca okur (kural 2), model çağrısı yok (kural 1).
 *
 * Uygunluk, günlük slotlarla AYNI kaynakta kalır ve ek olarak bir kartın gösterilebilmesi için gerekenleri
 * ister: yayında, görselli, fiyatlı, stokta, keşfe açık kategori. Bölümler karışmaz (kural 11):
 * - `curated`: seçilmiş havuzun (public_find.source = 'curated') bugünkü slotlarda OLMAYAN ürünleri, aynı
 *   kategori-dönüşümlü sırayla ve günlük dönüşle (`generate-discovery-slots.ts`).
 * - `organic`: kullanıcı keşfi (source = 'organic'), `rank_score` sırasıyla.
 * Kaynaklar yetmezse yedek az (ya da hiç) gelir; uygunluk gevşetilmez.
 */

import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { withStartingFrom } from "../product/get-price-comparison.ts";
import { dayNumber, SLOTS_PER_DAY } from "./generate-discovery-slots.ts";
import type { DiscoveryFeedItem } from "./types.ts";

export const DISCOVERY_RESERVE_LIMIT = 14;

export interface DiscoveryReserve {
  curated: DiscoveryFeedItem[];
  organic: DiscoveryFeedItem[];
}

type ReserveRow = {
  brand_name: string | null;
  product_id: string;
  slug: string;
  title: string;
  primary_image_url: string;
  min_price: string;
  offer_count: number;
  found_label: string | null;
};

function toItem(row: ReserveRow, source: DiscoveryFeedItem["source"]): DiscoveryFeedItem {
  return {
    productId: Number(row.product_id),
    slug: row.slug,
    title: row.title,
    primaryImageUrl: row.primary_image_url,
    minPrice: Number(row.min_price),
    offerCount: Number(row.offer_count),
    brandName: row.brand_name,
    source,
    foundLabel: source === "organic" ? row.found_label : null,
  };
}

export async function getDiscoveryReserve(
  db: Database,
  slotDate: string,
  limit = DISCOVERY_RESERVE_LIMIT,
): Promise<DiscoveryReserve> {
  const count = Math.max(0, Math.min(DISCOVERY_RESERVE_LIMIT, Math.floor(limit)));
  if (count === 0) return { curated: [], organic: [] };

  const notInSlots = sql`AND NOT EXISTS (
    SELECT 1 FROM discovery_slot ds WHERE ds.slot_date = ${slotDate}::date AND ds.product_id = p.id
  )`;
  const eligible = sql`
    p.publication_state = 'published' AND p.primary_image_url IS NOT NULL
    AND p.min_price > 0 AND p.in_stock_count > 0
    AND NOT EXISTS (
      SELECT 1 FROM category c WHERE c.id = p.category_id AND c.is_discoverable = FALSE
    )
    ${notInSlots}`;

  // Seçilmiş havuz: slot üretimiyle aynı kategori-dönüşümlü sıra, gün sayısına bağlı başlangıç.
  const curatedRows = (
    await db.execute<ReserveRow>(sql`
      SELECT p.id AS product_id, p.slug, p.title, p.primary_image_url, p.min_price, p.offer_count,
             NULL::text AS found_label, b.name AS brand_name
        FROM public_find pf
        JOIN product p ON p.id = pf.product_id
        LEFT JOIN brand b ON b.id = p.brand_id
       WHERE pf.source = 'curated' AND ${eligible}
       ORDER BY row_number() OVER (PARTITION BY p.category_id ORDER BY pf.product_id),
                p.category_id NULLS LAST, pf.product_id
    `)
  ).rows;
  const start =
    curatedRows.length > 0 ? (dayNumber(slotDate) * SLOTS_PER_DAY) % curatedRows.length : 0;
  const curated = Array.from(
    { length: Math.min(count, curatedRows.length) },
    (_, i) => curatedRows[(start + i) % curatedRows.length] as ReserveRow,
  );

  const organic = (
    await db.execute<ReserveRow>(sql`
      SELECT p.id AS product_id, p.slug, p.title, p.primary_image_url, p.min_price, p.offer_count,
             pf.found_label, b.name AS brand_name
        FROM public_find pf
        JOIN product p ON p.id = pf.product_id
        LEFT JOIN brand b ON b.id = p.brand_id
       WHERE pf.source = 'organic' AND ${eligible}
       ORDER BY pf.rank_score DESC, pf.product_id
       LIMIT ${count}
    `)
  ).rows;

  const [curatedItems, organicItems] = await Promise.all([
    withStartingFrom(
      db,
      curated.map((row) => toItem(row, "curated")),
    ),
    withStartingFrom(
      db,
      organic.map((row) => toItem(row, "organic")),
    ),
  ]);
  return { curated: curatedItems, organic: organicItems };
}
