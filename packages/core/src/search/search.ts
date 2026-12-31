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
import { candidateOf, gateItems, logRelevance } from "./relevance/gate.ts";
import { requirementFor } from "./relevance/load.ts";
import {
  judge,
  type RelevanceReason,
  type Requirement,
  relevanceMode,
} from "./relevance/relevance.ts";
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
  /**
   * Karar 0370: onceki sayfanin `nextCursor`u (ham aday konumu). Verilirse `offset` yerine kullanilir.
   */
  cursor?: number;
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

/** Dogrulayici bir sayfayi doldururken okudugu ham aday penceresi. */
export const RELEVANCE_WINDOW = 96;
/**
 * Istek basina pencere butcesi. Kalici bir erisim siniri DEGILDIR: butce dolarsa sayfa eksik doner ve
 * `nextCursor` kaldigi yerden surer.
 */
export const RELEVANCE_MAX_WINDOWS = 5;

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
  cursor?: number,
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
  const relevance = relevanceMode();
  const requirement = relevance === "off" ? null : await requirementFor(db, query.origin ?? query);
  if (requirement && relevance === "on") {
    return searchRelevant(db, query, sort, limit, offset, tokenThreshold, cursor, {
      requirement,
      fit,
    });
  }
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
  // `shadow`: yalniz olcum; liste degismez.
  if (requirement) gateItems(relevance, requirement, page.items);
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

/**
 * Karar 0370 (`SEARCH_RELEVANCE=on`): kesin celiskiler SQL'de, kategori agaci gerektirenler satirlar
 * okunduktan sonra elenir. Elenenin yerine ayni siradan sonraki adaylar gelir; sira degismez (imlec
 * tutarli kalsin). `offset` DOGRULANMIS urun sayisidir, `cursor` ham aday konumu.
 */
async function searchRelevant(
  db: Database,
  query: QueryObject,
  sort: TextSort,
  limit: number,
  offset: number,
  tokenThreshold: number | undefined,
  cursor: number | undefined,
  context: { requirement: Requirement; fit: Awaited<ReturnType<typeof queryTypeFit>> },
): Promise<SearchResult> {
  const start = cursor ?? 0;
  const window = Math.max(RELEVANCE_WINDOW, limit);
  const maxWindows = RELEVANCE_MAX_WINDOWS + Math.ceil(offset / window);
  const items: SearchResultItem[] = [];
  const removed = new Map<RelevanceReason, number>();
  let skip = cursor === undefined ? offset : 0;
  let skipped = 0;
  let scanned = 0;
  let position = start;
  let sqlTotal = 0;
  let sqlCapped = false;
  let exhausted = false;

  for (let w = 0; w < maxWindows && items.length < limit && !exhausted; w++) {
    const at = position;
    const result = await withCandidatePlan(db, query, async (tx, lookups) => {
      const statement = sql`
      ${scoredCtes(query, sort, false, tokenThreshold, undefined, lookups, context.fit?.profile ?? null, context.requirement)}
      SELECT s.*, count(*) OVER()::text AS total_count,
             (SELECT capped FROM cand_meta) AS total_capped
      FROM (${distinctImage(sql`scored`)}) s
      ORDER BY ${finalOrder(sort)}
      LIMIT ${window} OFFSET ${at}
    `;
      return timeSearchStage("statement", () => tx.execute<RawRow>(statement));
    });
    const page = toResult(result.rows, sort);
    noteSearchCapped(page.totalCapped === true);
    if (result.rows.length > 0) {
      sqlTotal = page.total;
      sqlCapped = page.totalCapped === true;
    }
    let consumed = 0;
    for (const item of page.items) {
      if (items.length >= limit) break;
      consumed++;
      scanned++;
      const { verdict, reason } = judge(context.requirement, candidateOf(item));
      if (verdict === "wrong" && reason !== null) {
        removed.set(reason, (removed.get(reason) ?? 0) + 1);
        continue;
      }
      if (skip > 0) {
        skip--;
        skipped++;
        continue;
      }
      items.push(item);
    }
    position += consumed;
    exhausted = page.items.length < window && consumed === page.items.length;
  }

  logRelevance("on", scanned, removed);
  const removedCount = [...removed.values()].reduce((sum, n) => sum + n, 0);
  // Dogrulanmis toplam yalniz liste bastan sona tarandiysa kesindir; aksi halde gorulen alt sinirdir.
  const complete = exhausted && start === 0;
  // Imlecle gelen sayfada onceki sayfalarin dogrulanmis urunleri `offset` kadardir.
  const verified = (cursor === undefined ? skipped : offset) + items.length;
  const total = !complete && removedCount === 0 ? sqlTotal : verified;
  const capped = complete ? false : removedCount > 0 ? !exhausted : sqlCapped;
  return {
    items,
    total,
    ...(capped ? { totalCapped: true } : {}),
    sort,
    nextCursor: exhausted ? null : position,
  };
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
    const relevance = relevanceMode();
    if (relevance !== "off") {
      const requirement = await requirementFor(db, query.origin ?? query);
      result = { ...result, items: gateItems(relevance, requirement, result.items) };
    }
  } else if (
    query.sort === "best_deal" ||
    query.sort === "lowest_price" ||
    query.sort === "best_match"
  ) {
    result = await searchByText(
      db,
      query,
      query.sort,
      limit,
      offset,
      pagination.tokenThreshold,
      pagination.cursor,
    );
  } else {
    result = await searchByText(
      db,
      query,
      "balanced",
      limit,
      offset,
      pagination.tokenThreshold,
      pagination.cursor,
    );
  }
  // 0037: kart fiyati varyantlar arasi baslangic fiyatiysa isaretlenir.
  return {
    ...result,
    items: await timeSearchStage("starting_from", () => withStartingFrom(db, result.items)),
  };
}
