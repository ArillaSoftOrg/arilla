/**
 * `search()` — docs/search.md "Sıralama": uc sekmenin ucu de burada.
 * Istek yolunda model cagrisi yok; girdi zaten ayristirilmis `QueryObject`
 * (metin ayristirma C1'in isi, bu fonksiyon ona bagimli degil).
 *
 * `DISTINCT ON` CTE ham `sql` sablonuyla yazilir: Drizzle 0.45'te LATERAL
 * join builder'i yok, "urun basina en iyi teklif" adimi bu sekilde en
 * dogal karsiligini buluyor.
 */

import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { visibleWithoutBestOfferSql } from "../offers/freshness.ts";
import { withStartingFrom } from "../product/get-price-comparison.ts";
import { arrayParam } from "./ranking.ts";
import {
  type SearchResult,
  type SearchResultItem,
  UnsupportedSortForIntentError,
} from "./result-types.ts";
import { searchRulesMode } from "./rules/config.ts";
import { ruleplanFor } from "./rules/guard.ts";
import { countRulePlan, syncRuleSnapshot } from "./rules/repository.ts";
import {
  BEST_OFFER_ORIGIN_COLUMNS,
  bestOfferCte,
  buildFilterClause,
  distinctImage,
  finalOrder,
  foreignPriceOf,
  merchantIdsOf,
  type OriginColumns,
  scoredCtes,
  type TextSort,
  withCandidatePlan,
} from "./search-sql.ts";
import {
  notePlanSummary,
  noteSearchCall,
  noteSearchCapped,
  searchExplainRequested,
  summarizeSearchPlan,
  timeSearchStage,
} from "./stage-trace.ts";
import { typeFit } from "./type-fit.ts";
import { queryTypeFit } from "./type-fit-profile.ts";
import type { QueryObject } from "./types.ts";

export interface SearchPagination {
  /** docs/search.md: "Varsayilan 24 sonuc". */
  limit?: number;
  offset?: number;
  /**
   * Metin kapisinin token esigi (varsayilan `TOKEN_MATCH_THRESHOLD`). Yalnizca
   * bulanik (typo) fallback asamasi dusurur; cagiran ayrica
   * `pg_trgm.strict_word_similarity_threshold`u ayni degere ceker.
   */
  tokenThreshold?: number;
}

/** intent -> similarity_edge.kind (docs/search.md, "intent" tablosu). */
const INTENT_KIND: Partial<
  Record<QueryObject["intent"], readonly ("same" | "visual" | "semantic")[]>
> = {
  same_cheaper: ["same"],
  similar_cheaper: ["visual", "semantic"],
};

type RawRow = Record<string, unknown> &
  OriginColumns & {
    id: string;
    public_id: string;
    slug: string;
    title: string;
    primary_image_url: string | null;
    brand_name: string | null;
    category_path: string | null;
    current_price: string | null;
    in_stock: boolean | null;
    trust_score: number | null;
    current_percentile: number | null;
    list_price_inflated: boolean | null;
    offer_count: number;
    total_count: string;
    total_capped?: boolean | null;
    score: number;
  };

function toResultItem(row: RawRow): SearchResultItem {
  const foreignPrice = foreignPriceOf(row);
  return {
    productId: Number(row.id),
    publicId: row.public_id,
    slug: row.slug,
    title: row.title,
    primaryImageUrl: row.primary_image_url,
    minPrice: row.current_price === null ? null : Number(row.current_price),
    brandName: row.brand_name,
    categoryPath: row.category_path,
    merchantTrustScore: row.trust_score,
    inStock: row.in_stock,
    currentPercentile: row.current_percentile,
    listPriceInflated: row.list_price_inflated ?? false,
    offerCount: Number(row.offer_count),
    score: row.score,
    ...(foreignPrice ? { foreignPrice } : {}),
    merchantName: row.merchant_name ?? null,
  };
}

function toResult(rows: RawRow[], sort: QueryObject["sort"]): SearchResult {
  return {
    items: rows.map(toResultItem),
    total: rows.length === 0 ? 0 : Number(rows[0]?.total_count ?? 0),
    ...(rows[0]?.total_capped === true ? { totalCapped: true } : {}),
    sort,
  };
}

/**
 * Metin sekmeleri: kapidan gecen urunler (`scoredCtes`), ayni gorselden tek
 * kart (`distinctImage`), sekmenin siralamasi. Yapi taslari `search-sql.ts`'te;
 * yonetim arama tanisi da onlari kullanir.
 */
async function searchByText(
  db: Database,
  query: QueryObject,
  sort: TextSort,
  limit: number,
  offset: number,
  tokenThreshold?: number,
): Promise<SearchResult> {
  // Karar 0225: kural seti acikken etkin surum (en fazla 30 sn'de bir tek satir) ve plan sayaci.
  const rulesMode = searchRulesMode();
  if (rulesMode !== "off") {
    await syncRuleSnapshot(db);
    countRulePlan(
      ruleplanFor(query.text, { role: query.product_role }),
      rulesMode === "on" ? "text" : "shadow",
    );
  }
  const fit = await queryTypeFit(db, query);
  const result = await withCandidatePlan(db, query, async (tx, lookups) => {
    const statement = sql`
    ${scoredCtes(query, sort, false, tokenThreshold, undefined, lookups, fit?.profile ?? null)}
    SELECT s.*, count(*) OVER()::text AS total_count,
           (SELECT capped FROM cand_meta) AS total_capped
    FROM (${distinctImage(sql`scored`)}) s
    ORDER BY ${finalOrder(sort)}
    LIMIT ${limit} OFFSET ${offset}
  `;
    const rows = await timeSearchStage("statement", () => tx.execute<RawRow>(statement));
    // F0a olcumu: yalniz benchmark izi isterse ayni ifadenin plani (sonuc satirlari degismez).
    if (searchExplainRequested()) {
      const plan = await tx.execute<{ "QUERY PLAN": unknown }>(
        sql`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${statement}`,
      );
      const summary = summarizeSearchPlan(plan.rows[0]?.["QUERY PLAN"]);
      if (summary) notePlanSummary(summary);
    }
    return rows;
  });
  noteSearchCapped(result.rows[0]?.total_capped === true);
  const page = toResult(result.rows, sort);
  if (!fit) return page;
  // SQL kesin yanlislari elemisti; kategori agaci gerektiren durumlar (baslik baska turu adlandiriyor ve
  // kategorisi onu dogruluyor) burada elenir. Bunlar SQL sirasinda zaten sondadir.
  const graded = page.items.map((item) => ({
    item,
    fit: typeFit(fit.profile, item.title, item.categoryPath, fit.taxonomy),
  }));
  const kept = graded.filter((entry) => entry.fit !== "wrong");
  // Fiyat sekmelerinin sirasi degismez; alaka siralarinda tek isareti olumsuz urun sayfa sonuna iner.
  const items = (
    sort === "balanced" || sort === "best_match"
      ? [
          ...kept.filter((entry) => entry.fit === "fit"),
          ...kept.filter((entry) => entry.fit === "unsure"),
        ]
      : kept
  ).map((entry) => entry.item);
  return { ...page, items, total: page.total - (page.items.length - items.length) };
}

async function searchByClosestMatch(
  db: Database,
  query: QueryObject,
  anchorProductId: number,
  kinds: readonly string[],
  limit: number,
  offset: number,
): Promise<SearchResult> {
  const merchantIds = merchantIdsOf(query.filters);
  const inStockOnly = query.filters.in_stock_only ?? false;

  const result = await db.execute<RawRow>(sql`
    WITH edges AS (
      -- Cift yonlu yazilir; yalnizca product_a okunur (similarity_lookup_idx).
      SELECT product_b AS other_id, max(score) AS score
      FROM similarity_edge
      WHERE product_a = ${anchorProductId} AND kind = ANY(${arrayParam(kinds)}::text[])
      GROUP BY product_b
    ),
    ${bestOfferCte(inStockOnly, merchantIds, null, sql`o.product_id IN (SELECT other_id FROM edges)`)}
    SELECT p.id, p.public_id, p.slug, p.title, p.primary_image_url,
           b.name AS brand_name, c.path AS category_path,
           bo.current_price, bo.in_stock, bo.trust_score,
           pps.current_percentile, pps.list_price_inflated, p.offer_count,
           ${BEST_OFFER_ORIGIN_COLUMNS},
           count(*) OVER()::text AS total_count,
           e.score::double precision AS score
    FROM product p
    JOIN edges e ON e.other_id = p.id
    LEFT JOIN best_offer bo ON bo.product_id = p.id
    LEFT JOIN product_price_stats pps ON pps.product_id = p.id
    LEFT JOIN brand b ON b.id = p.brand_id
    LEFT JOIN category c ON c.id = p.category_id
    WHERE p.id <> ${anchorProductId} AND p.publication_state = 'published'
      AND ${visibleWithoutBestOfferSql("p", "bo")}
      AND ${buildFilterClause(query.filters)}
    ORDER BY e.score DESC, p.id ASC
    LIMIT ${limit} OFFSET ${offset}
  `);
  return toResult(result.rows, "closest_match");
}

/**
 * Verilen urunlerin kartlari, metin aramasiyla AYNI kesin suzgec, gorunurluk ve en iyi teklif
 * kurallariyla (karar 0190: yalniz-anlamsal adaylarin kartlari). Suzgeci gecmeyen urun DONMEZ.
 * Sira, verilen kimlik sirasidir.
 */
export async function cardsForProducts(
  db: Database,
  productIds: readonly number[],
  filters: QueryObject["filters"],
): Promise<SearchResultItem[]> {
  const ids = [...new Set(productIds)].filter((id) => Number.isSafeInteger(id) && id > 0);
  if (ids.length === 0) return [];
  const inStockOnly = filters.in_stock_only ?? false;
  const result = await db.execute<RawRow>(sql`
    WITH wanted AS (
      SELECT id, ord FROM unnest(${sql.param(ids)}::bigint[]) WITH ORDINALITY AS w(id, ord)
    ),
    ${bestOfferCte(inStockOnly, merchantIdsOf(filters), null, sql`o.product_id IN (SELECT id FROM wanted)`)}
    SELECT p.id, p.public_id, p.slug, p.title, p.primary_image_url,
           b.name AS brand_name, c.path AS category_path,
           bo.current_price, bo.in_stock, bo.trust_score,
           pps.current_percentile, pps.list_price_inflated, p.offer_count,
           ${BEST_OFFER_ORIGIN_COLUMNS},
           '0'::text AS total_count,
           0::double precision AS score
    FROM wanted w
    JOIN product p ON p.id = w.id
    JOIN best_offer bo ON bo.product_id = p.id
    LEFT JOIN product_price_stats pps ON pps.product_id = p.id
    LEFT JOIN brand b ON b.id = p.brand_id
    LEFT JOIN category c ON c.id = p.category_id
    WHERE p.publication_state = 'published'
      AND ${visibleWithoutBestOfferSql("p", "bo")}
      AND ${buildFilterClause(filters)}
    ORDER BY w.ord
  `);
  return withStartingFrom(db, result.rows.map(toResultItem));
}

export async function search(
  db: Database,
  query: QueryObject,
  pagination: SearchPagination = {},
): Promise<SearchResult> {
  const limit = pagination.limit ?? 24;
  const offset = pagination.offset ?? 0;
  noteSearchCall();

  let result: SearchResult;
  if (query.sort === "closest_match") {
    const kinds = INTENT_KIND[query.intent];
    if (!kinds || query.anchor?.type !== "product") {
      throw new UnsupportedSortForIntentError(query.intent, query.sort);
    }
    result = await searchByClosestMatch(db, query, query.anchor.id, kinds, limit, offset);
  } else if (
    query.sort === "best_deal" ||
    query.sort === "lowest_price" ||
    query.sort === "best_match"
  ) {
    result = await searchByText(db, query, query.sort, limit, offset, pagination.tokenThreshold);
  } else {
    result = await searchByText(db, query, "balanced", limit, offset, pagination.tokenThreshold);
  }
  // 0037: kart fiyati varyantlar arasi baslangic fiyatiysa isaretlenir.
  return {
    ...result,
    items: await timeSearchStage("starting_from", () => withStartingFrom(db, result.items)),
  };
}
