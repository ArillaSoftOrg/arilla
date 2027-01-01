/**
 * Read side of the observed price drops (decision 0379). `price_drop` is built by the batch job;
 * this file never reads price history. A row is shown only while the live offer still carries the
 * dropped price and its last verification is recent enough.
 */
import type { Database } from "@arilla/db";
import { type SQL, sql } from "drizzle-orm";
import { approximateTry, type FxQuote, latestFxQuote } from "../pricing/fx.ts";
import { FOREIGN_SCOPE, PRICE_DROP_SECTIONS, type PriceDropScope } from "./categories.ts";

/** Same limits as the batch job: collected TL stores 24 h, feeds 48 h. */
const MAX_AGE_COLLECTED_HOURS = 24;
const MAX_AGE_FEED_HOURS = 48;
/** One-off rows from an authorised source that cannot be refreshed yet (decision 0402). */
const MAX_AGE_MARKET_HOURS = 7 * 24;
export const PRICE_DROP_ROW_SIZE = 12;
export const PRICE_DROP_PAGE_SIZE = 48;
const MAX_PAGE = 100;

export const PRICE_DROP_SORTS = [
  "dusus",
  "tasarruf",
  "yeni",
  "fiyat-artan",
  "fiyat-azalan",
] as const;
export type PriceDropSort = (typeof PRICE_DROP_SORTS)[number];

export interface PriceDropItem {
  productId: number;
  slug: string;
  title: string;
  brandName: string | null;
  merchantName: string;
  imageUrl: string | null;
  currency: string;
  /** Minor units of `currency`. */
  currentPrice: number;
  referencePrice: number;
  savings: number;
  dropPercent: number;
  /** `previous`: compared with the last verified day, not with a 30-day median. */
  method: "previous" | "median" | "market";
  /** Last verified observation of the current price, ISO 8601. */
  verifiedAt: string;
  /** Observed prices, oldest first; only verified days. */
  spark: number[];
  /** Approximate TL amounts for a foreign currency; null for TL or without a fresh rate. */
  approxTry: { currentPrice: number; savings: number } | null;
}

export interface PriceDropSummary {
  count: number;
  averagePercent: number;
  maxPercent: number;
}

export interface PriceDropSection extends PriceDropSummary {
  key: PriceDropScope;
  label: string;
  items: PriceDropItem[];
}

export interface PriceDropOverview {
  /** Largest TL drops that started in the last 24 hours. */
  today: PriceDropItem[];
  sections: PriceDropSection[];
  foreign: PriceDropSection | null;
}

export interface PriceDropListInput {
  scope: PriceDropScope;
  brandId?: number | undefined;
  merchantId?: number | undefined;
  /** Minor units of the scope's currency. */
  minPrice?: number | undefined;
  maxPrice?: number | undefined;
  minDropPercent?: number | undefined;
  sort?: PriceDropSort | undefined;
  page?: number | undefined;
}

export interface PriceDropFacet {
  id: number;
  name: string;
  count: number;
}

export interface PriceDropList {
  items: PriceDropItem[];
  total: number;
  page: number;
  pageCount: number;
  summary: PriceDropSummary | null;
  brands: PriceDropFacet[];
  merchants: PriceDropFacet[];
}

interface ItemRow extends Record<string, unknown> {
  product_id: string | number;
  slug: string;
  title: string;
  brand_name: string | null;
  merchant_name: string;
  image_url: string | null;
  currency: string;
  current_price: string | number;
  reference_price: string | number;
  savings: string | number;
  drop_bp: number;
  method: "previous" | "median" | "market";
  spark: [string, number][];
  verified_at: Date | string;
}

function live(now: Date): SQL {
  const at = now.toISOString();
  return sql`
    FROM price_drop d
    JOIN offer o ON o.id = d.offer_id AND o.product_id = d.product_id AND o.is_active
                AND o.in_stock AND o.current_price = d.current_price
    JOIN product p ON p.id = d.product_id AND p.publication_state = 'published'
    JOIN merchant m ON m.id = d.merchant_id AND m.is_active
    LEFT JOIN brand b ON b.id = d.brand_id
   WHERE d.verified_at >= ${at}::timestamptz - make_interval(hours =>
         CASE WHEN d.method = 'market' THEN ${MAX_AGE_MARKET_HOURS}::int
              WHEN m.source_type = 'user_discovered'
              THEN ${MAX_AGE_COLLECTED_HOURS}::int ELSE ${MAX_AGE_FEED_HOURS}::int END)`;
}

const ITEM_COLUMNS = sql`d.product_id, p.slug, p.title, b.name AS brand_name,
  m.name AS merchant_name, p.primary_image_url AS image_url, d.currency, d.current_price,
  d.reference_price, d.savings, d.drop_bp, d.method, d.spark, d.verified_at`;

const ORDER: Record<PriceDropSort, SQL> = {
  dusus: sql`d.drop_bp DESC, d.offer_id`,
  tasarruf: sql`d.savings DESC, d.offer_id`,
  yeni: sql`d.dropped_at DESC, d.offer_id`,
  "fiyat-artan": sql`d.current_price, d.offer_id`,
  "fiyat-azalan": sql`d.current_price DESC, d.offer_id`,
};

const scopeFilter = (scope: PriceDropScope): SQL =>
  scope === FOREIGN_SCOPE.key
    ? sql`d.currency <> 'TRY'`
    : sql`d.currency = 'TRY' AND d.category_key = ${scope}`;

async function toItems(db: Database, rows: readonly ItemRow[], now: Date) {
  const quotes = new Map<string, FxQuote | null>();
  for (const currency of new Set(rows.map((row) => row.currency))) {
    if (currency !== "TRY") quotes.set(currency, await latestFxQuote(db, currency));
  }
  return rows.map((row): PriceDropItem => {
    const currentPrice = Number(row.current_price);
    const savings = Number(row.savings);
    const quote = quotes.get(row.currency) ?? null;
    const approxCurrent = approximateTry(currentPrice, row.currency, quote, now);
    const approxSavings = approximateTry(savings, row.currency, quote, now);
    return {
      productId: Number(row.product_id),
      slug: row.slug,
      title: row.title,
      brandName: row.brand_name,
      merchantName: row.merchant_name,
      imageUrl: row.image_url,
      currency: row.currency,
      currentPrice,
      referencePrice: Number(row.reference_price),
      savings,
      // Rounded down: never claim more than was observed.
      dropPercent: Math.floor(row.drop_bp / 100),
      method: row.method,
      verifiedAt: new Date(row.verified_at).toISOString(),
      spark: row.spark.map(([, price]) => price),
      approxTry:
        approxCurrent && approxSavings
          ? { currentPrice: approxCurrent.approxTryMinor, savings: approxSavings.approxTryMinor }
          : null,
    };
  });
}

async function items(
  db: Database,
  where: SQL,
  order: SQL,
  limit: number,
  offset: number,
  now: Date,
) {
  const result = await db.execute<ItemRow>(
    sql`SELECT ${ITEM_COLUMNS} ${live(now)} AND ${where} ORDER BY ${order}
        LIMIT ${limit} OFFSET ${offset}`,
  );
  return toItems(db, result.rows, now);
}

interface SummaryRow extends Record<string, unknown> {
  scope: string;
  count: number;
  average_bp: number;
  max_bp: number;
}

const summaryOf = (row: SummaryRow): PriceDropSummary => ({
  count: row.count,
  averagePercent: Math.floor(row.average_bp / 100),
  maxPercent: Math.floor(row.max_bp / 100),
});

async function summaries(db: Database, where: SQL, now: Date) {
  const result = await db.execute<SummaryRow>(
    sql`SELECT CASE WHEN d.currency = 'TRY' THEN d.category_key ELSE ${FOREIGN_SCOPE.key} END AS scope,
               count(*)::int AS count, avg(d.drop_bp)::int AS average_bp,
               max(d.drop_bp)::int AS max_bp
          ${live(now)} AND ${where}
         GROUP BY 1`,
  );
  return new Map(result.rows.map((row) => [row.scope, summaryOf(row)]));
}

/** Empty sections are left out; numbers come from the same rows the cards come from. */
export async function getPriceDropOverview(
  db: Database,
  now: Date = new Date(),
): Promise<PriceDropOverview> {
  const totals = await summaries(db, sql`TRUE`, now);
  const section = async (scope: {
    key: PriceDropScope;
    label: string;
  }): Promise<PriceDropSection | null> => {
    const summary = totals.get(scope.key);
    if (!summary) return null;
    const rows = await items(db, scopeFilter(scope.key), ORDER.dusus, PRICE_DROP_ROW_SIZE, 0, now);
    return { ...scope, ...summary, items: rows };
  };
  const yesterday = new Date(now.getTime() - 24 * 3_600_000).toISOString();
  const [today, sections, foreign] = await Promise.all([
    items(
      db,
      sql`d.currency = 'TRY' AND d.dropped_at >= ${yesterday}::timestamptz`,
      ORDER.dusus,
      PRICE_DROP_ROW_SIZE,
      0,
      now,
    ),
    Promise.all(PRICE_DROP_SECTIONS.map(section)),
    section(FOREIGN_SCOPE),
  ]);
  return { today, sections: sections.filter((entry) => entry !== null), foreign };
}

async function facets(db: Database, where: SQL, id: SQL, name: SQL, now: Date) {
  const result = await db.execute<{ id: string; name: string; count: number }>(
    sql`SELECT ${id} AS id, ${name} AS name, count(*)::int AS count
          ${live(now)} AND ${where} AND ${id} IS NOT NULL
         GROUP BY 1, 2 ORDER BY 3 DESC, 2 LIMIT 50`,
  );
  return result.rows.map((row) => ({ id: Number(row.id), name: row.name, count: row.count }));
}

const positive = (value: number | undefined): value is number =>
  value !== undefined && Number.isSafeInteger(value) && value > 0;

export async function getPriceDropList(
  db: Database,
  input: PriceDropListInput,
  now: Date = new Date(),
): Promise<PriceDropList> {
  const scope = scopeFilter(input.scope);
  const filters: SQL[] = [scope];
  if (positive(input.brandId)) filters.push(sql`d.brand_id = ${input.brandId}`);
  if (positive(input.merchantId)) filters.push(sql`d.merchant_id = ${input.merchantId}`);
  if (positive(input.minPrice)) filters.push(sql`d.current_price >= ${input.minPrice}`);
  if (positive(input.maxPrice)) filters.push(sql`d.current_price <= ${input.maxPrice}`);
  if (positive(input.minDropPercent)) {
    filters.push(sql`d.drop_bp >= ${input.minDropPercent * 100}`);
  }
  const where = sql.join(filters, sql` AND `);

  const [filtered, overall, brands, merchants] = await Promise.all([
    summaries(db, where, now),
    summaries(db, scope, now),
    facets(db, scope, sql`d.brand_id`, sql`b.name`, now),
    facets(db, scope, sql`d.merchant_id`, sql`m.name`, now),
  ]);
  const total = filtered.get(input.scope)?.count ?? 0;
  const pageCount = Math.min(MAX_PAGE, Math.max(1, Math.ceil(total / PRICE_DROP_PAGE_SIZE)));
  const page = positive(input.page) ? Math.min(input.page, pageCount) : 1;
  const rows = await items(
    db,
    where,
    ORDER[input.sort ?? "dusus"],
    PRICE_DROP_PAGE_SIZE,
    (page - 1) * PRICE_DROP_PAGE_SIZE,
    now,
  );
  return {
    items: rows,
    total,
    page,
    pageCount,
    summary: overall.get(input.scope) ?? null,
    brands,
    merchants,
  };
}
