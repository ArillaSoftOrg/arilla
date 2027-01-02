import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { offerVerifiedSql, productHasVerifiableOfferSql } from "../offers/freshness.ts";
import { withStartingFrom } from "../product/get-price-comparison.ts";
import type { HomepageProduct } from "./get-homepage-products.ts";
import {
  HOME_DISCOVER_EXCLUDE,
  HOME_DISCOVER_INCLUDE,
  HOME_DISCOVER_MIN_PRICE_KURUS,
  HOME_DISCOVER_POOL_SIZE,
  type HomeDiscoverGroup,
  interleaveCandidates,
  normalizeTitleKey,
  type PoolCandidate,
} from "./home-discover-rules.ts";

/** Kategori başına okunan aday üst sınırı (kategori indeksi, ucuz tarama). */
const PER_CATEGORY_SCAN = 60;
/** Grup başına havuza alınan üst sınır; doğrulanmış teklif araması yalnız bunlar için çalışır. */
const PER_GROUP_KEEP = 40;

type Row = {
  id: string;
  slug: string;
  title: string;
  grp: HomeDiscoverGroup;
  group_rank: string;
  model_key: string | null;
  primary_image_url: string;
  min_price: string;
  offer_count: number;
  hq_image: boolean;
};

/**
 * Ana sayfa Keşfet havuzu (karar 0264). Kurallar sorgu seviyesindedir:
 * - yalnız izinli kategori ağacı (+ `is_discoverable`), iç giyim/yedek parça hariç;
 * - güncel (doğrulanmış, stoklu, TRY) en düşük teklif en az 250 TL: hem `product.min_price`
 *   hem gösterilen teklif fiyatı; fiyatsız/geçersiz ürün girmez;
 * - yayında, görselli, görseli `broken/removed` işaretli olmayan;
 * - görsel kalitesi (aktif ve ≥400 px görsel) bir TERCİHTİR: sıralamada öne alınır, şart değildir.
 * Kural gevşetilmez: yeterli ürün yoksa daha az (hatta sıfır) döner.
 * Sınırlı: kategori başına en çok 60 aday okunur, havuz en çok 60 üründür; istek yolunda
 * kayıt yazılmaz. Gün için deterministik (aynı gün herkes aynı havuzu görür).
 * Not: başlık-görsel uyumsuzluğunu gösteren bir veri sinyali yoktur; yalnız kırık/kaldırılmış
 * görsel kaydı ele alınır.
 */
export async function getHomeDiscoverFeed(
  db: Database,
  day: string,
  limit: number = HOME_DISCOVER_POOL_SIZE,
): Promise<HomepageProduct[]> {
  const size = Math.max(1, Math.min(HOME_DISCOVER_POOL_SIZE, Math.floor(limit)));
  const includeRows = sql.join(
    HOME_DISCOVER_INCLUDE.map((r) => sql`(${r.group}, ${r.path})`),
    sql`, `,
  );
  const excludeRows = sql.join(
    HOME_DISCOVER_EXCLUDE.map((p) => sql`(${p})`),
    sql`, `,
  );
  const result = await db.execute<Row>(sql`
    WITH inc(grp, p) AS (VALUES ${includeRows}),
    exc(p) AS (VALUES ${excludeRows}),
    cats AS (
      SELECT DISTINCT ON (c.id) c.id, inc.grp
      FROM category c
      JOIN inc ON c.path = inc.p OR c.path LIKE inc.p || '/%'
      WHERE c.is_discoverable
        AND NOT EXISTS (SELECT 1 FROM exc WHERE c.path = exc.p OR c.path LIKE exc.p || '/%')
      ORDER BY c.id, length(inc.p) DESC
    ),
    scanned AS (
      SELECT cats.grp, p.id, p.slug, p.title, p.model_key, p.primary_image_url,
             p.min_price, p.offer_count
      FROM cats
      CROSS JOIN LATERAL (
        SELECT p.id, p.slug, p.title, p.model_key, p.primary_image_url, p.min_price, p.offer_count
        FROM product p
        WHERE p.category_id = cats.id
          AND p.publication_state = 'published'
          AND p.min_price >= ${HOME_DISCOVER_MIN_PRICE_KURUS}
          AND p.offer_count > 0 AND p.in_stock_count > 0
          AND p.primary_image_url IS NOT NULL
        LIMIT ${PER_CATEGORY_SCAN}
      ) p
    ),
    ranked AS (
      SELECT s.*, row_number() OVER (PARTITION BY s.grp ORDER BY md5(s.id::text || ${day})) AS group_rank
      FROM scanned s
      WHERE ${productHasVerifiableOfferSql("s")}
        AND NOT EXISTS (
          SELECT 1 FROM offer o JOIN offer_image oi ON oi.offer_id = o.id
          WHERE o.product_id = s.id AND oi.status IN ('broken', 'removed')
            AND (oi.source_url = s.primary_image_url OR oi.r2_url = s.primary_image_url)
        )
    ),
    kept AS (
      SELECT * FROM ranked WHERE group_rank <= ${PER_GROUP_KEEP}
    )
    SELECT k.id, k.slug, k.title, k.grp, k.group_rank, k.model_key, k.primary_image_url,
           bo.current_price AS min_price, k.offer_count,
           EXISTS (
             SELECT 1 FROM offer o2 JOIN offer_image oi2 ON oi2.offer_id = o2.id
             WHERE o2.product_id = k.id AND oi2.status = 'active'
               AND oi2.width >= 400 AND oi2.height >= 400
           ) AS hq_image
    FROM kept k
    JOIN LATERAL (
      SELECT o.current_price FROM offer o JOIN merchant m ON m.id = o.merchant_id
      WHERE o.product_id = k.id AND o.is_active AND m.is_active
        AND o.currency = 'TRY' AND o.current_price >= ${HOME_DISCOVER_MIN_PRICE_KURUS}
        AND o.in_stock AND ${offerVerifiedSql("o")}
      ORDER BY offer_stock_tier(o.in_stock, o.attributes_raw->>'stock_state'),
               offer_total(o.current_price, o.shipping_cost, o.free_shipping_threshold),
               m.trust_score DESC, o.id LIMIT 1
    ) bo ON TRUE
  `);

  // Görsel kalitesi tercihi: kaliteli görselli ürünler grup içinde öne alınır.
  const byGroup = new Map<HomeDiscoverGroup, Row[]>();
  for (const row of result.rows) {
    const list = byGroup.get(row.grp) ?? [];
    list.push(row);
    byGroup.set(row.grp, list);
  }
  const candidates: Array<PoolCandidate & { row: Row }> = [];
  const titleSeen = new Set<string>();
  for (const [group, rows] of byGroup) {
    rows.sort(
      (a, b) =>
        Number(b.hq_image) - Number(a.hq_image) || Number(a.group_rank) - Number(b.group_rank),
    );
    rows.forEach((row, index) => {
      const titleKey = normalizeTitleKey(row.title);
      // Aynı başlık (farklı teklif/kopya) ikinci kez girmez.
      if (titleSeen.has(`${group}:${titleKey}`)) return;
      titleSeen.add(`${group}:${titleKey}`);
      candidates.push({
        productId: Number(row.id),
        group,
        groupRank: index + 1,
        dedupeKey: row.model_key ? `m:${row.model_key}` : `t:${titleKey}`,
        row,
      });
    });
  }

  const picked = interleaveCandidates(candidates, size);
  return withStartingFrom(
    db,
    picked.map(({ row }) => ({
      productId: Number(row.id),
      slug: row.slug,
      title: row.title,
      primaryImageUrl: row.primary_image_url,
      minPrice: Number(row.min_price),
      offerCount: Number(row.offer_count),
    })),
  );
}
