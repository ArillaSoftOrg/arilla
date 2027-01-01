/**
 * `/ara/link` — yapıştırılan ürün linkine benzer katalog ürünleri
 * (docs/decisions/0035). Bu dosya yalnızca OKUR.
 *
 * İstek yolunda model çağrısı yok (CLAUDE.md kural 1): kaynak görselin
 * embedding'ini Python worker'ı üretir ve `link_resolution_request.image_embedding_id`
 * ile bağlar. Burada yapılan, `/ara/gorsel` ile aynı pgvector komşu okuması,
 * başlık üzerinde pg_trgm benzerliği (0019 indeksi) ve barkod/üretici kodu
 * eşitliğidir. `similarity_edge` kullanılmaz: kaynak ürün katalogda değil.
 */
import { type Database, embedding, offer } from "@arilla/db";
import { and, eq, sql } from "drizzle-orm";
import { offerVerifiedSql } from "../offers/freshness.ts";
import { loadLexiconCached } from "../search/lexicon-cache.ts";
import { arrayParam } from "../search/ranking.ts";
import { foldedTitleExpr, foldForMatch } from "../search/text-match.ts";
import { searchByImageVector } from "../search/visual-search.ts";
import {
  applyCategoryGate,
  applyPreferences,
  type CandidateFacts,
  expandTerms,
  resolveCategoryPath,
} from "./link-preference-filter.ts";
import {
  hasLinkPreferences,
  type LinkPreferenceOutcome,
  type LinkPreferences,
} from "./link-preferences.ts";
import {
  type IdentityEvidence,
  type LinkCandidate,
  normalizeGtin,
  rankLinkCandidates,
} from "./link-ranking.ts";
import { findReusableLinkRequest, IN_FLIGHT_TTL_MS } from "./link-resolution.ts";
import type { ListingKey } from "./link-url-hints.ts";

/** Sayfadan okunan kaynak ürün. Yalnızca bulunan alanlar dolu; hiçbiri tahmin değil. */
export interface LinkSource {
  site: string;
  title: string | null;
  brand: string | null;
  category: string | null;
  gtin: string | null;
  mpn: string | null;
  sku: string | null;
  imageUrl: string | null;
  /** Kuruş; yalnızca yapılandırılmış veriden ve para birimiyle birlikte. */
  price: number | null;
  currency: string | null;
  extractionLayer: "json_ld" | "opengraph" | "heuristic" | null;
  imageStatus: string | null;
}

export type LinkSearchState =
  | { kind: "none" }
  | { kind: "pending"; requestId: string }
  | { kind: "failed"; errorCode: string }
  | {
      kind: "resolved";
      requestId: string;
      offerId: number | null;
      imageEmbeddingId: number | null;
      source: LinkSource;
    };

function str(value: unknown, max = 500): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

function safeImageUrl(value: unknown): string | null {
  const raw = str(value, 2048);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * `source` JSONB'sini savunmacı biçimde okur. Worker'ın yazdığı her alan tip
 * denetiminden geçer: sayfa kullanıcı kaynaklıdır, içinden `javascript:` bir
 * görsel adresi ya da sayı olmayan bir fiyat gelebilir.
 */
export function parseLinkSource(raw: unknown): LinkSource | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const site = str(value.site, 255);
  if (!site) return null;

  const price =
    typeof value.price === "number" && Number.isSafeInteger(value.price) && value.price > 0
      ? value.price
      : null;
  const currency =
    typeof value.currency === "string" && /^[A-Z]{3}$/.test(value.currency) ? value.currency : null;
  const layer = value.extraction_layer;

  return {
    site,
    title: str(value.title),
    brand: str(value.brand, 200),
    category: str(value.category, 300),
    gtin: str(value.gtin, 32),
    mpn: str(value.mpn, 100),
    sku: str(value.sku, 100),
    imageUrl: safeImageUrl(value.image_url),
    // Fiyat ve para birimi birlikte vardır ya da ikisi de yoktur.
    price: price !== null && currency !== null ? price : null,
    currency: price !== null && currency !== null ? currency : null,
    extractionLayer:
      layer === "json_ld" || layer === "opengraph" || layer === "heuristic" ? layer : null,
    imageStatus: str(value.image_status, 40),
  };
}

/**
 * Kanonik adres için sayfanın göstereceği durum. Karar penceresi
 * `findReusableLinkRequest` ile aynıdır: sayfanın gösterdiği ile kuyruğun
 * yeniden kullandığı istek hiçbir zaman ayrışmaz.
 */
export async function getLinkSearchState(
  db: Database,
  normalizedUrl: string,
  now: Date = new Date(),
): Promise<LinkSearchState> {
  const row = await findReusableLinkRequest(db, normalizedUrl, now);
  if (!row) return { kind: "none" };

  if (row.status === "queued" || row.status === "processing") {
    return { kind: "pending", requestId: row.id };
  }
  if (row.status === "failed") {
    return { kind: "failed", errorCode: row.errorCode ?? "unexpected" };
  }
  const source = parseLinkSource(row.source);
  if (!source) {
    // Eski worker'ın çözdüğü satır (0021 öncesi): sinyal yok, arama yapılamaz.
    return { kind: "failed", errorCode: "no_product" };
  }
  return {
    kind: "resolved",
    requestId: row.id,
    offerId: row.offerId,
    imageEmbeddingId: row.imageEmbeddingId,
    source,
  };
}

/** Bekleme istemcisinin ne kadar süre sonra vazgeçeceği: sunucunun ölü saydığı süre. */
export const LINK_SEARCH_CLIENT_TIMEOUT_MS = IN_FLIGHT_TTL_MS;

export interface LinkResultItem {
  productId: number;
  slug: string;
  title: string;
  primaryImageUrl: string | null;
  minPrice: number | null;
  offerCount: number;
  brandName: string | null;
  score: number;
  /** `product.color`; yalnızca tercihli aramada doldurulur. */
  color?: string | null;
}

export interface LinkSameProduct extends LinkResultItem {
  evidence: IdentityEvidence;
}

export interface LinkSearchResults {
  same: LinkSameProduct[];
  similar: LinkResultItem[];
  signals: { image: boolean; text: boolean; identity: boolean };
  /** Tercih yoksa applied=[], unapplied=[], droppedByPreferences=0. */
  preferences: LinkPreferenceOutcome;
}

interface ProductRow extends Record<string, unknown> {
  id: string;
  slug: string;
  title: string;
  primary_image_url: string | null;
  brand_name: string | null;
  current_price: string | null;
  offer_count: number;
}

/** Aday listesinin kaç katı çekilir: birleşince tekrarlar düşer. */
const CANDIDATE_POOL = 48;
const RESULT_LIMIT = 24;
/**
 * Tercih varken süzgeç adayları azaltır; havuz genişletilir. Eşikler aynı
 * kalır (görsel taban, pg_trgm `%`): yeni alakasız aday girmez, yalnızca
 * zaten eşiği geçen daha çok aday süzgece ulaşır.
 */
const CANDIDATE_POOL_WITH_PREFERENCES = 120;

/**
 * Görsel benzerlik tabanı (jina-clip-v2, img512-v1). Yerel katalogdaki gerçek
 * vektörlerin tüm çiftleri (0035): farklı kategori + farklı marka p90 0.650,
 * p99 0.742; aynı kategori + farklı marka p90 0.718; aynı kategori + aynı
 * marka p50 0.748. 0.72 ilgisiz çiftlerin ~%95-99'unu eler, kategorideki
 * başka markaların üst dilimini (asıl "benzer ürün") tutar. Altındaki görsel
 * komşu gösterilmez: kötü bir benzer göstermek, az göstermekten kötüdür (0018).
 */
export const VISUAL_MIN_SIMILARITY = 0.72;

/**
 * Adayın (`c`) kart fiyatı: aktif mağazanın en ucuz aktif TRY teklifi. Yalnızca seçilen
 * adaylar için okunur; eskiden her link aramasında tüm TRY teklifleri taranıyordu.
 */
const candidateBestOffer = sql`
    LEFT JOIN LATERAL (
      SELECT o.current_price
      FROM offer o
      JOIN merchant m ON m.id = o.merchant_id AND m.is_active
      WHERE o.product_id = c.id AND o.is_active AND o.currency = 'TRY'
        AND ${offerVerifiedSql("o")}
      ORDER BY offer_stock_tier(o.in_stock, o.attributes_raw->>'stock_state'),
               offer_total(o.current_price, o.shipping_cost, o.free_shipping_threshold) ASC NULLS LAST,
               m.trust_score DESC, o.id
      LIMIT 1
    ) bo ON TRUE`;

/** pg_trgm `%` eşiği (varsayılan 0.3) indeksle çalışır; ölçüm: 0035. */
async function textCandidates(
  db: Database,
  text: string,
  brand: string | null,
  limit: number = CANDIDATE_POOL,
): Promise<{ candidates: LinkCandidate[]; rows: ProductRow[] }> {
  const folded = foldForMatch(text).slice(0, 300);
  if (folded.replace(/[^\p{L}\p{N}]/gu, "").length < 3) return { candidates: [], rows: [] };
  const brandFolded = brand ? foldForMatch(brand) : null;
  const titleExpr = foldedTitleExpr(sql`p.title`);
  const brandExpr = foldedTitleExpr(sql`b.name`);

  const result = await db.execute<ProductRow & { text_score: number; brand_match: boolean }>(sql`
    WITH c AS (
      SELECT p.id, p.slug, p.title, p.primary_image_url, b.name AS brand_name, p.offer_count,
             similarity(${titleExpr}, ${folded})::double precision AS text_score,
             (${brandFolded}::text IS NOT NULL AND b.name IS NOT NULL AND ${brandExpr} = ${brandFolded}) AS brand_match
      FROM product p
      LEFT JOIN brand b ON b.id = p.brand_id
      WHERE p.offer_count > 0 AND p.publication_state = 'published' AND ${titleExpr} % ${folded}
      ORDER BY text_score DESC, p.id ASC
      LIMIT ${limit}
    )
    SELECT c.id, c.slug, c.title, c.primary_image_url, c.brand_name, bo.current_price,
           c.offer_count, c.text_score, c.brand_match
    FROM c
    ${candidateBestOffer}
    ORDER BY c.text_score DESC, c.id ASC
  `);
  return {
    rows: result.rows,
    candidates: result.rows.map((row) => ({
      productId: Number(row.id),
      text: Number(row.text_score),
      brandMatch: Boolean(row.brand_match),
    })),
  };
}

/** Barkod ya da (aynı marka + üretici kodu) eşitliği — "aynı ürün" kanıtı. */
async function identityCandidates(
  db: Database,
  source: LinkSource,
): Promise<{ candidates: LinkCandidate[]; rows: ProductRow[] }> {
  const gtin = normalizeGtin(source.gtin);
  const mpn = source.mpn ? foldForMatch(source.mpn).replace(/\s+/g, "") : null;
  const brand = source.brand ? foldForMatch(source.brand) : null;
  if (!gtin && !(mpn && brand)) return { candidates: [], rows: [] };

  const brandExpr = foldedTitleExpr(sql`b.name`);
  const result = await db.execute<ProductRow & { evidence: IdentityEvidence }>(sql`
    WITH c AS (
    SELECT p.id, p.slug, p.title, p.primary_image_url, b.name AS brand_name, p.offer_count,
           CASE WHEN ${gtin}::text IS NOT NULL
                 AND lpad(regexp_replace(coalesce(p.gtin, ''), '\\D', '', 'g'), 14, '0') = ${gtin}
                THEN 'gtin' ELSE 'mpn' END AS evidence
    FROM product p
    LEFT JOIN brand b ON b.id = p.brand_id
    WHERE p.offer_count > 0 AND p.publication_state = 'published' AND (
      (${gtin}::text IS NOT NULL AND p.gtin IS NOT NULL
        AND lpad(regexp_replace(p.gtin, '\\D', '', 'g'), 14, '0') = ${gtin})
      OR (${mpn}::text IS NOT NULL AND ${brand}::text IS NOT NULL AND p.mpn IS NOT NULL
        AND b.name IS NOT NULL AND ${brandExpr} = ${brand}
        AND replace(lower(p.mpn), ' ', '') = ${mpn})
    )
    LIMIT 10
    )
    SELECT c.id, c.slug, c.title, c.primary_image_url, c.brand_name, bo.current_price,
           c.offer_count, c.evidence
    FROM c
    ${candidateBestOffer}
  `);
  return {
    rows: result.rows,
    candidates: result.rows.map((row) => ({
      productId: Number(row.id),
      brandMatch: true,
      identity: row.evidence,
    })),
  };
}

/** Yapıştırılan mağaza ilanı katalogdaysa onun ürünü (karar 0334). */
async function listingCandidates(
  db: Database,
  listing: ListingKey | null,
): Promise<{ candidates: LinkCandidate[]; rows: ProductRow[] }> {
  if (!listing) return { candidates: [], rows: [] };
  const result = await db.execute<ProductRow>(sql`
    WITH c AS (
      SELECT p.id, p.slug, p.title, p.primary_image_url, b.name AS brand_name, p.offer_count
      FROM merchant sm
      JOIN offer so ON so.merchant_id = sm.id AND so.external_id = ${listing.listingId}
      JOIN product p ON p.id = so.product_id
      LEFT JOIN brand b ON b.id = p.brand_id
      WHERE sm.domain = ${listing.domain}
        AND p.offer_count > 0 AND p.publication_state = 'published'
      LIMIT 1
    )
    SELECT c.id, c.slug, c.title, c.primary_image_url, c.brand_name, bo.current_price, c.offer_count
    FROM c
    ${candidateBestOffer}
  `);
  return {
    rows: result.rows,
    candidates: result.rows.map((row) => ({
      productId: Number(row.id),
      brandMatch: true,
      identity: "url",
    })),
  };
}

async function sourceVector(
  db: Database,
  embeddingId: number | null,
): Promise<{ vector: number[]; modelVersion: string } | null> {
  if (embeddingId === null) return null;
  const rows = await db
    .select({ vector: embedding.vector, modelVersion: embedding.modelVersion })
    .from(embedding)
    .where(and(eq(embedding.id, embeddingId), eq(embedding.kind, "image")))
    .limit(1);
  return rows[0] ?? null;
}

async function sourceProductId(db: Database, offerId: number | null): Promise<number | null> {
  if (offerId === null) return null;
  const rows = await db
    .select({ productId: offer.productId })
    .from(offer)
    .where(eq(offer.id, offerId))
    .limit(1);
  return rows[0]?.productId ?? null;
}

/**
 * Hibrit arama: görsel komşular + başlık benzerliği + marka + kimlik.
 * Hiçbir sinyal yoksa boş döner; sahte ya da "popüler" sonuçla doldurulmaz.
 */
export async function findLinkSearchResults(
  db: Database,
  state: Extract<LinkSearchState, { kind: "resolved" }>,
  preferences?: LinkPreferences,
  listing: ListingKey | null = null,
): Promise<LinkSearchResults> {
  const { source } = state;
  const withPreferences = hasLinkPreferences(preferences);
  const pool = withPreferences ? CANDIDATE_POOL_WITH_PREFERENCES : CANDIDATE_POOL;
  const query = [source.brand, source.title].filter(Boolean).join(" ");

  const [vector, excludedProductId] = await Promise.all([
    sourceVector(db, state.imageEmbeddingId),
    sourceProductId(db, state.offerId),
  ]);

  const [visualItems, text, identity, listed] = await Promise.all([
    vector
      ? searchByImageVector(db, vector.vector, vector.modelVersion, { limit: pool })
      : Promise.resolve([]),
    source.title ? textCandidates(db, query, source.brand, pool) : Promise.resolve(null),
    identityCandidates(db, source),
    listingCandidates(db, listing),
  ]);
  const listedIds = new Set(listed.candidates.map((candidate) => candidate.productId));

  const visualKept = visualItems.filter((item) => item.similarityScore >= VISUAL_MIN_SIMILARITY);
  const visual: LinkCandidate[] = visualKept.map((item) => ({
    productId: item.productId,
    visual: item.similarityScore,
    brandMatch: false,
  }));
  // Görsel sinyal yalnızca tabanı geçen bir komşu varsa "kullanıldı" sayılır;
  // yoksa ağırlıklar metin + markaya döner.
  const imageUsed = visual.length > 0;

  const ranked = rankLinkCandidates(
    [visual, text?.candidates ?? [], identity.candidates, listed.candidates],
    {
      hasImage: imageUsed,
      // Tercih süzgeci sıralamadan SONRA çalışır: önce kesmek uygun adayı atardı.
      limit: withPreferences ? Number.MAX_SAFE_INTEGER : RESULT_LIMIT,
      excludeProductIds:
        excludedProductId !== null && !listedIds.has(excludedProductId) ? [excludedProductId] : [],
    },
  );

  // Kart verisi: görsel sonuçlar tipli nesne, metin/kimlik ham satır.
  const details = new Map<number, Omit<LinkResultItem, "score">>();
  for (const item of visualKept) {
    details.set(item.productId, {
      productId: item.productId,
      slug: item.slug,
      title: item.title,
      primaryImageUrl: item.primaryImageUrl,
      minPrice: item.minPrice,
      offerCount: item.offerCount,
      brandName: null,
    });
  }
  for (const row of [...(text?.rows ?? []), ...identity.rows, ...listed.rows]) {
    const productId = Number(row.id);
    details.set(productId, {
      productId,
      slug: row.slug,
      title: row.title,
      primaryImageUrl: row.primary_image_url,
      minPrice: row.current_price === null ? null : Number(row.current_price),
      offerCount: Number(row.offer_count),
      brandName: row.brand_name,
    });
  }

  const same: LinkSameProduct[] = [];
  for (const candidate of ranked.same) {
    const detail = details.get(candidate.productId);
    if (detail && candidate.identity) {
      same.push({ ...detail, score: candidate.score, evidence: candidate.identity });
    }
  }
  let similar: LinkResultItem[] = [];
  for (const candidate of ranked.similar) {
    const detail = details.get(candidate.productId);
    if (detail) similar.push({ ...detail, score: candidate.score });
  }

  let outcome: LinkPreferenceOutcome = { applied: [], unapplied: [], droppedByPreferences: 0 };
  let finalSame = same;
  if (preferences && withPreferences) {
    const facts = await loadCandidateFacts(db, [...same, ...similar], details);
    const lexicon = await loadLexiconCached(db);
    // Kategori kapısı yalnızca tercihli aramada; tercihsiz sonuç değişmez.
    const categoryPath = resolveCategoryPath(source.category, lexicon);
    similar = applyCategoryGate(similar, facts, categoryPath);
    const filtered = applyPreferences({
      similar,
      same,
      facts,
      preferences,
      colorTerms: expandTerms(preferences.colors ?? [], lexicon, ["color"]),
      styleTerms: expandTerms(preferences.styles ?? [], lexicon, ["style", "material"]),
    });
    similar = filtered.similar.slice(0, RESULT_LIMIT);
    outcome = filtered.outcome;
    // "Aynı ürün" kimlik kanıtlıdır: tercihle elenmez, yalnızca renk bilgisi eklenir.
    finalSame = same.map((item) => ({ ...item, color: facts.get(item.productId)?.color ?? null }));
    similar = similar.map((item) => ({ ...item, color: facts.get(item.productId)?.color ?? null }));
  }

  return {
    same: finalSame,
    similar,
    signals: {
      image: imageUsed,
      text: (text?.candidates.length ?? 0) > 0,
      identity: identity.candidates.length + listed.candidates.length > 0,
    },
    preferences: outcome,
  };
}

/**
 * Tercihin dayandığı katalog alanları: tek toplu sorgu. Fiyat zaten kart
 * verisinde (en ucuz aktif teklif); renk, öznitelik ve kategori yolu burada.
 */
async function loadCandidateFacts(
  db: Database,
  items: readonly { productId: number }[],
  details: ReadonlyMap<number, Omit<LinkResultItem, "score">>,
): Promise<Map<number, CandidateFacts>> {
  const ids = [...new Set(items.map((item) => item.productId))];
  const facts = new Map<number, CandidateFacts>();
  if (ids.length === 0) return facts;
  const result = await db.execute<{
    id: string;
    color: string | null;
    attributes: Record<string, unknown> | null;
    category_path: string | null;
  }>(sql`
    SELECT p.id, p.color, p.attributes, c.path AS category_path
    FROM product p
    LEFT JOIN category c ON c.id = p.category_id
    WHERE p.id = ANY(${arrayParam(ids.map(String))}::bigint[])
  `);
  for (const row of result.rows) {
    const productId = Number(row.id);
    facts.set(productId, {
      productId,
      minPrice: details.get(productId)?.minPrice ?? null,
      color: row.color,
      attributes: row.attributes,
      categoryPath: row.category_path,
    });
  }
  return facts;
}
