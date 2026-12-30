/**
 * `/trendler` ve `/trendler/<slug>` okuma yolu (karar 0077). Istek yolu
 * yalnizca okur: baglari `services/ingest/curate` toplu isi yazar.
 *
 * Gosterilebilir urun = gorselli + fiyatli + stokta. Bu, curate'tan SONRA bir
 * urun stoktan dustuyse izgaranin kirik kart gostermemesi icin okuma aninda
 * uygulanir. Liste TEK toplu sorgu + TEK pencere sorgusudur (N+1 yok).
 */

import { type Database, trend as trendTable } from "@arilla/db";
import { and, eq, sql } from "drizzle-orm";
import { withStartingFrom } from "../product/get-price-comparison.ts";
import { coverSrcSet } from "../storage/cover-variants.ts";
import { heroCandidateUrls, resolveTrendHero } from "./hero.ts";
import {
  isTrendTermReadEnabled,
  LEGACY_TAXONOMY,
  legacyClassification,
  type PublicTrendsSource,
  type PublicTrendTaxonomy,
  type PublicTrendTerm,
  type TrendTermClassification,
} from "./public-taxonomy.ts";
import {
  isTrendIndexable,
  isTrendInSitemap,
  isTrendListed,
  isTrendSchedulePolicyEnabled,
  istanbulDayOf,
  trendPhase,
  trendScheduleNote,
} from "./schedule.ts";
import { isTrendSchemaMissing, warnTrendSchemaMissing } from "./schema-guard.ts";
import { isTrendActiveNow } from "./sections.ts";
import {
  type PublicShowcase,
  SHOWCASE_DEFAULT_MAX_VISIBLE,
  type ShowcaseCandidate,
  selectShowcases,
} from "./showcases.ts";
import {
  MIN_PUBLIC_TREND_PRODUCTS,
  type SitemapTrend,
  TREND_THUMBNAIL_POOL,
  type TrendDetail,
  type TrendProductItem,
  type TrendSummary,
  type TrendThumbnail,
} from "./types.ts";

/**
 * `product` takma adi `p` ile kullanilir. Disa acik: yonetim trend listesi
 * (karar 0086) gorunurlugu AYNI kosulla hesaplar, kural tek yerde kalir.
 */
export const TREND_SHOWABLE_PRODUCT_SQL = sql.raw(
  "p.publication_state = 'published' AND p.primary_image_url IS NOT NULL AND p.min_price > 0 AND p.in_stock_count > 0",
);

interface ListRow {
  id: string | number;
  slug: string;
  title: string;
  description: string;
  category: TrendSummary["category"];
  trend_type: TrendSummary["trendType"];
  featured: boolean;
  hero_image_url: string | null;
  hero_media_key: string | null;
  hero_media_width: number | null;
  hero_focal_x: number | null;
  hero_focal_y: number | null;
  active_from: Date | string | null;
  active_until: Date | string | null;
  product_count: string | number;
  starting_price: string | number | null;
}

interface ThumbRow {
  trend_id: string | number;
  product_id: string | number;
  title: string;
  brand_name: string | null;
  image_url: string;
}

interface ProductRow {
  product_id: string | number;
  slug: string;
  title: string;
  brand_name: string | null;
  primary_image_url: string | null;
  min_price: string | number | null;
  offer_count: number;
}

/** Odak noktası yalnız ikisi birlikte doluysa; 4 ondalığa yuvarlanır (REAL gürültüsü). */
function focalOf(x: number | null, y: number | null): { x: number; y: number } | null {
  if (x === null || y === null) return null;
  return { x: Math.round(Number(x) * 10_000) / 10_000, y: Math.round(Number(y) * 10_000) / 10_000 };
}

function toDate(value: Date | string | null): Date | null {
  return value === null ? null : new Date(value);
}

/**
 * Gorunur trend satirlari: yayinlanmis ve `MIN_PUBLIC_TREND_PRODUCTS` gosterilebilir
 * urunu olan, `sort_order` sirasinda. `/trendler` listesi ve sitemap AYNI kosulu
 * buradan okur.
 */
async function loadPublicTrendRows(db: Database): Promise<ListRow[]> {
  const listed = await db.execute(sql`
    SELECT t.id, t.slug, t.title, t.description, t.category, t.trend_type, t.featured,
           t.hero_image_url, t.hero_media_key, t.hero_media_width, t.hero_focal_x, t.hero_focal_y, t.active_from, t.active_until,
           count(*) AS product_count, min(p.min_price) AS starting_price
      FROM trend t
      JOIN trend_product tp ON tp.trend_id = t.id
      JOIN product p ON p.id = tp.product_id AND ${TREND_SHOWABLE_PRODUCT_SQL}
     WHERE t.status = 'published'
     GROUP BY t.id
    HAVING count(*) >= ${MIN_PUBLIC_TREND_PRODUCTS}
     ORDER BY t.sort_order, t.id
  `);
  return listed.rows as unknown as ListRow[];
}

/** Yayinlanmis ve yeterli urunu olan trendler, `sort_order` sirasinda. */
async function loadPublicTrends(db: Database, now: Date = new Date()): Promise<TrendSummary[]> {
  const rows = await loadPublicTrendRows(db);
  if (rows.length === 0) return [];

  const ids = rows.map((row) => Number(row.id));
  const thumbs = await db.execute(sql`
    SELECT x.trend_id, x.product_id, x.title, x.brand_name, x.image_url
      FROM (
        SELECT tp.trend_id, p.id AS product_id, p.title, b.name AS brand_name,
               p.primary_image_url AS image_url,
               row_number() OVER (PARTITION BY tp.trend_id ORDER BY tp.sort_order) AS rank
          FROM trend_product tp
          JOIN product p ON p.id = tp.product_id AND ${TREND_SHOWABLE_PRODUCT_SQL}
          LEFT JOIN brand b ON b.id = p.brand_id
         WHERE tp.trend_id IN (${sql.join(
           ids.map((id) => sql`${id}`),
           sql`, `,
         )})
      ) x
     WHERE x.rank <= ${TREND_THUMBNAIL_POOL}
     ORDER BY x.trend_id, x.rank
  `);
  const byTrend = new Map<number, TrendThumbnail[]>();
  for (const row of thumbs.rows as unknown as ThumbRow[]) {
    const key = Number(row.trend_id);
    const list = byTrend.get(key) ?? [];
    list.push({
      productId: Number(row.product_id),
      title: row.title,
      brandName: row.brand_name,
      imageUrl: row.image_url,
    });
    byTrend.set(key, list);
  }

  return rows.map((row) => {
    const thumbnails = byTrend.get(Number(row.id)) ?? [];
    const hero = resolveTrendHero(row.hero_image_url, thumbnails[0]?.imageUrl);
    return {
      heroCandidates: heroCandidateUrls(
        row.hero_image_url,
        thumbnails.map((thumb) => thumb.imageUrl),
      ),
      id: Number(row.id),
      slug: row.slug,
      title: row.title,
      description: row.description,
      category: row.category,
      trendType: row.trend_type,
      featured: row.featured,
      activeNow: isTrendActiveNow(
        {
          trendType: row.trend_type,
          activeFrom: toDate(row.active_from),
          activeUntil: toDate(row.active_until),
        },
        now,
      ),
      phase: trendPhase(
        {
          trendType: row.trend_type,
          activeFrom: toDate(row.active_from),
          activeUntil: toDate(row.active_until),
        },
        now,
      ),
      heroImageUrl: hero.url,
      heroSource: hero.source,
      heroFocal: hero.source === "trend" ? focalOf(row.hero_focal_x, row.hero_focal_y) : null,
      heroSrcSet:
        hero.source === "trend"
          ? coverSrcSet(row.hero_image_url, row.hero_media_key, row.hero_media_width)
          : null,
      productCount: Number(row.product_count),
      startingPrice: row.starting_price === null ? null : Number(row.starting_price),
      thumbnails,
    };
  });
}

/**
 * Tek trend + urun izgarasi. Yayinlanmamis, bulunamayan ya da
 * `MIN_PUBLIC_TREND_PRODUCTS`tan az gosterilebilir urunu olan trend icin
 * `null` (sayfa 404 verir). Sira: `trend_product.sort_order`.
 */
async function loadTrendBySlug(
  db: Database,
  slug: string,
  now: Date = new Date(),
): Promise<TrendDetail | null> {
  const [row] = await db
    .select()
    .from(trendTable)
    .where(and(eq(trendTable.slug, slug), eq(trendTable.status, "published")))
    .limit(1);
  if (!row) return null;

  const result = await db.execute(sql`
    SELECT p.id AS product_id, p.slug, p.title, b.name AS brand_name, p.primary_image_url,
           p.min_price, p.offer_count
      FROM trend_product tp
      JOIN product p ON p.id = tp.product_id AND ${TREND_SHOWABLE_PRODUCT_SQL}
      LEFT JOIN brand b ON b.id = p.brand_id
     WHERE tp.trend_id = ${row.id}
     ORDER BY tp.sort_order
  `);
  const productRows = result.rows as unknown as ProductRow[];
  if (productRows.length < MIN_PUBLIC_TREND_PRODUCTS) return null;

  const products: TrendProductItem[] = await withStartingFrom(
    db,
    productRows.map((product) => ({
      productId: Number(product.product_id),
      slug: product.slug,
      title: product.title,
      brandName: product.brand_name,
      primaryImageUrl: product.primary_image_url,
      minPrice: product.min_price === null ? null : Number(product.min_price),
      offerCount: product.offer_count,
    })),
  ).then((items) => items.map((item) => ({ ...item, priceFromVariants: item.priceFromVariants })));

  const hero = resolveTrendHero(row.heroImageUrl, products[0]?.primaryImageUrl);
  const prices = products.flatMap((item) => (item.minPrice === null ? [] : [item.minPrice]));
  return {
    trend: {
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      category: row.category,
      trendType: row.trendType,
      featured: row.featured,
      activeNow: isTrendActiveNow(row, now),
      phase: trendPhase(row, now),
      scheduleStartDay: row.activeFrom ? istanbulDayOf(row.activeFrom) : null,
      heroImageUrl: hero.url,
      heroSource: hero.source,
      heroFocal: hero.source === "trend" ? focalOf(row.heroFocalX, row.heroFocalY) : null,
      heroSrcSet:
        hero.source === "trend"
          ? coverSrcSet(row.heroImageUrl, row.heroMediaKey, row.heroMediaWidth)
          : null,
      heroCandidates: heroCandidateUrls(
        row.heroImageUrl,
        products.map((item) => item.primaryImageUrl),
      ),
      productCount: products.length,
      startingPrice: prices.length > 0 ? Math.min(...prices) : null,
      thumbnails: products.slice(0, TREND_THUMBNAIL_POOL).flatMap((item) =>
        item.primaryImageUrl
          ? [
              {
                productId: item.productId,
                title: item.title,
                brandName: item.brandName,
                imageUrl: item.primaryImageUrl,
              },
            ]
          : [],
      ),
    },
    products,
  };
}

interface TermRow {
  id: string | number;
  kind: "category" | "theme";
  slug: string;
  label: string;
  sort_order: number;
  dedupe_rank: number;
  description: string | null;
}

interface LinkRow {
  trend_id: string | number;
  slug: string;
  kind: "category" | "theme";
  role: "primary" | "secondary" | "member";
}

export interface PublicTrendsPage {
  trends: TrendSummary[];
  taxonomy: PublicTrendTaxonomy;
  source: PublicTrendsSource;
  /** Gösterilecek tematik vitrinler, sırasıyla (karar 0359). */
  showcases: PublicShowcase[];
}

interface ShowcaseRow {
  id: string | number;
  slug: string;
  label: string;
  description: string | null;
  sort_order: number;
  is_visible: boolean;
  showcase_published: boolean;
  showcase_from: Date | string | null;
  showcase_until: Date | string | null;
  showcase_archived_at: Date | string | null;
  trend_id: string | number | null;
  showcase_position: number | null;
  max_visible: number | null;
}

/** 0160 öncesi şema (kolon ya da ayar tablosu yok): geçiş süresince sabit Öğrenci bölümü korunur. */
function isShowcaseSchemaMissing(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    const code = (current as { code?: unknown }).code;
    if (code === "42703") return /showcase_/.test(current.message);
    if (code === "42P01") return /trend_showcase_setting/.test(current.message);
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** Terim okuması kapalıyken (geri alma yolu): eski sütunlardan türeyen Sezonluk ve Öğrenci bölümleri. */
export function legacyShowcases(trends: readonly TrendSummary[]): PublicShowcase[] {
  return LEGACY_TAXONOMY.themes.flatMap((theme) => {
    const trendIds = trends
      .filter((t) => legacyClassification(t).themes.includes(theme.slug))
      .map((t) => t.id);
    return trendIds.length > 0
      ? [
          {
            slug: theme.slug,
            label: theme.slug === "ogrenci" ? "Öğrencilere Özel" : theme.label,
            description: theme.description,
            trendIds,
            curated: false,
          },
        ]
      : [];
  });
}

/** Yayında işaretli vitrinler ve üyeleri (TEK sorgu) + görünür sayısı sınırı. */
async function loadShowcases(
  db: Database,
  trends: readonly TrendSummary[],
  now: Date,
): Promise<PublicShowcase[]> {
  const rows = (
    await db.execute(sql`
      SELECT t.id, t.slug, t.label, t.description, t.sort_order, t.is_visible,
             t.showcase_published, t.showcase_from, t.showcase_until, t.showcase_archived_at,
             l.trend_id, l.showcase_position,
             (SELECT max_visible FROM trend_showcase_setting) AS max_visible
        FROM trend_term t
        LEFT JOIN trend_term_link l ON l.term_id = t.id
       WHERE t.kind = 'theme' AND t.showcase_published AND t.showcase_archived_at IS NULL`)
  ).rows as unknown as ShowcaseRow[];
  const byId = new Map<number, ShowcaseCandidate>();
  for (const row of rows) {
    const id = Number(row.id);
    const entry = byId.get(id) ?? {
      id,
      slug: row.slug,
      label: row.label,
      description: row.description,
      sortOrder: Number(row.sort_order),
      isVisible: row.is_visible,
      published: row.showcase_published,
      from: toDate(row.showcase_from),
      until: toDate(row.showcase_until),
      archivedAt: toDate(row.showcase_archived_at),
      members: [],
    };
    if (row.trend_id !== null) {
      entry.members.push({ trendId: Number(row.trend_id), position: row.showcase_position });
    }
    byId.set(id, entry);
  }
  return selectShowcases(
    [...byId.values()],
    trends.map((t) => t.id),
    rows[0]?.max_visible ?? SHOWCASE_DEFAULT_MAX_VISIBLE,
    now,
  );
}

/**
 * Ilişkilerden okuma (karar 0317, F3): SABIT 2 ek sorgu (gorunur terimler + listedeki trendlerin
 * baglari); trend sayisindan bagimsiz, N+1 yok. Gizli terim ve ona yapilan atamalar disarida kalir.
 * `trend.category` OKUNMAZ: bilincli kategorisiz/temasiz koleksiyon eski sutuna dusmez.
 */
async function loadTermClassification(
  db: Database,
  trends: TrendSummary[],
): Promise<{ taxonomy: PublicTrendTaxonomy; trends: TrendSummary[] }> {
  const termRows = (
    await db.execute(sql`
      SELECT id, kind, slug, label, sort_order, dedupe_rank, description
        FROM trend_term WHERE is_visible ORDER BY sort_order, id`)
  ).rows as unknown as TermRow[];
  const toTerm = (row: TermRow): PublicTrendTerm => ({
    slug: row.slug,
    label: row.label,
    sortOrder: Number(row.sort_order),
    dedupeRank: Number(row.dedupe_rank),
    description: row.kind === "theme" ? row.description : null,
  });
  const taxonomy: PublicTrendTaxonomy = {
    categories: termRows.filter((row) => row.kind === "category").map(toTerm),
    themes: termRows.filter((row) => row.kind === "theme").map(toTerm),
  };
  const themeOrder = new Map(taxonomy.themes.map((term, index) => [term.slug, index]));

  const byTrend = new Map<number, TrendTermClassification>();
  if (trends.length > 0) {
    const links = (
      await db.execute(sql`
        SELECT l.trend_id, t.slug, l.kind, l.role
          FROM trend_term_link l
          JOIN trend_term t ON t.id = l.term_id AND t.is_visible
         WHERE l.trend_id IN (${sql.join(
           trends.map((item) => sql`${item.id}`),
           sql`, `,
         )})
         ORDER BY l.trend_id, t.sort_order, t.id`)
    ).rows as unknown as LinkRow[];
    for (const link of links) {
      const key = Number(link.trend_id);
      const entry = byTrend.get(key) ?? { primary: null, secondary: [], themes: [] };
      if (link.kind === "theme") entry.themes.push(link.slug);
      else if (link.role === "primary") entry.primary = link.slug;
      else entry.secondary.push(link.slug);
      byTrend.set(key, entry);
    }
    for (const entry of byTrend.values()) {
      entry.themes.sort((a, b) => (themeOrder.get(a) ?? 0) - (themeOrder.get(b) ?? 0));
    }
  }
  return {
    taxonomy,
    trends: trends.map((item) => ({
      ...item,
      classification: byTrend.get(item.id) ?? { primary: null, secondary: [], themes: [] },
    })),
  };
}

function isTermSchemaMissing(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    const code = (current as { code?: unknown }).code;
    if (code === "42P01")
      return /relation "trend_term(_link)?" does not exist/.test(current.message);
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * `/trendler` sayfasinin verisi: trendler + kategori/tema taksonomisi + her trendin uyeligi.
 * `TRENDS_TERM_READ=on` ise iliskilerden; degilse (varsayilan) eski sutunlardan AYNI sekle turetilir.
 * Terim tablolari yoksa eski yola duser (uyari loglanir). Gorunurluk/esik/sira kurallari ikisinde de
 * AYNI trend sorgusundan gelir.
 */
export async function getPublicTrendsPage(
  db: Database,
  now: Date = new Date(),
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<PublicTrendsPage> {
  const trends = await getPublicTrends(db, now, env);
  if (isTrendTermReadEnabled(env)) {
    try {
      const loaded = await loadTermClassification(db, trends);
      try {
        return { ...loaded, source: "terms", showcases: await loadShowcases(db, trends, now) };
      } catch (error) {
        if (!isShowcaseSchemaMissing(error)) throw error;
        console.warn("[trendler] vitrin şeması yok; sabit Öğrenci bölümü gösteriliyor");
        return { ...loaded, source: "terms", showcases: legacyShowcases(trends) };
      }
    } catch (error) {
      if (!isTermSchemaMissing(error)) throw error;
      console.warn("[trendler] trend_term tablolari yok; eski okuma yoluna dusuluyor");
    }
  }
  return {
    source: "legacy",
    taxonomy: LEGACY_TAXONOMY,
    trends: trends.map((item) => ({ ...item, classification: legacyClassification(item) })),
    showcases: legacyShowcases(trends),
  };
}

/**
 * Yayinlanmis ve yeterli urunu olan trendler, `sort_order` sirasinda. Trend
 * semasi henuz yoksa (0056 oncesi) bos liste doner ve uyari loglanir; baska
 * hatalar firlatilir.
 */
export async function getPublicTrends(
  db: Database,
  now: Date = new Date(),
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<TrendSummary[]> {
  try {
    const trends = await loadPublicTrends(db, now);
    // Takvim politikasi (karar 0319, `TRENDS_SCHEDULE_POLICY`): yaklasan ve suresi dolan koleksiyon
    // butun listelemelerden (ana sayfa, One Cikanlar, kategori, tema, Tum koleksiyonlar) cikar.
    if (!isTrendSchedulePolicyEnabled(env)) return trends;
    return trends.filter((item) => isTrendListed(item.phase ?? "permanent"));
  } catch (error) {
    if (!isTrendSchemaMissing(error)) throw error;
    warnTrendSchemaMissing();
    return [];
  }
}

/**
 * Sitemap'e girecek trendler (docs/sitemap.md, karar 0158): `/trendler` ile AYNI gorunurluk
 * (`loadPublicTrendRows`: yayinda + `MIN_PUBLIC_TREND_PRODUCTS` gosterilebilir urun).
 * Yayin penceresi (`active_from/until`) bakilmaz: karar 0077'ye gore editoryal tahmindir,
 * erisim siniri degildir; mevsimlik sayfa yil boyu yayinda ve indekslenebilir kalir.
 *
 * Istek aninda okunur, onbellek yok: trend sayisi kucuktur ve yayindan kalkan ya da esik
 * altina dusen trend bir sonraki istekte haritadan cikar (sayfanin 404 karariyla ayni an).
 * Sema yoksa bos liste.
 */
export async function listSitemapTrends(
  db: Database,
  now: Date = new Date(),
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<SitemapTrend[]> {
  try {
    const rows = await loadPublicTrendRows(db);
    // Bayrak aciksa (karar 0319): yaklasan ve biten kampanya haritada yok; biten sezonluk kalir.
    const policy = isTrendSchedulePolicyEnabled(env);
    return rows
      .filter(
        (row) =>
          !policy ||
          isTrendInSitemap(
            trendPhase(
              {
                trendType: row.trend_type,
                activeFrom: toDate(row.active_from),
                activeUntil: toDate(row.active_until),
              },
              now,
            ),
            row.trend_type,
          ),
      )
      .map((row) => ({ slug: row.slug }));
  } catch (error) {
    if (!isTrendSchemaMissing(error)) throw error;
    warnTrendSchemaMissing();
    return [];
  }
}

/** Tek trend + urun izgarasi; sema yoksa `null` (404). Bkz. `loadTrendBySlug`. */
export async function getTrendBySlug(
  db: Database,
  slug: string,
  now: Date = new Date(),
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<TrendDetail | null> {
  try {
    const detail = await loadTrendBySlug(db, slug, now);
    if (!detail) return null;
    // Dogrudan URL her fazda 200 doner; yalniz indekslenebilirlik degisir (bayrak aciksa).
    const phase = detail.trend.phase ?? "permanent";
    const indexable = isTrendSchedulePolicyEnabled(env)
      ? isTrendIndexable(phase, detail.trend.trendType)
      : true;
    const scheduleNote = isTrendSchedulePolicyEnabled(env)
      ? trendScheduleNote(phase, detail.trend.trendType)
      : null;
    const scheduleStartDay =
      scheduleNote === "upcoming" ? (detail.trend.scheduleStartDay ?? null) : null;
    return {
      ...detail,
      trend: { ...detail.trend, indexable, scheduleNote, scheduleStartDay },
    };
  } catch (error) {
    if (!isTrendSchemaMissing(error)) throw error;
    warnTrendSchemaMissing();
    return null;
  }
}
