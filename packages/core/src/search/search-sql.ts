/**
 * `search()`'in metin sekmeleri ("Bizim seçtiklerimiz", "En iyi fırsatlar")
 * için SQL yapı taşları. Tek kaynak: `/ara` (`search.ts`) ve yönetim arama
 * tanısı (`search-explain.ts`) aynı CTE'leri, aynı filtreyi, aynı metin
 * kapısını ve aynı skor ifadesini kullanır; tanı ikinci bir sıralama yazmaz.
 *
 * Dahili detay — `index.ts`'ten dışa açılmaz.
 */

import type { Database } from "@arilla/db";
import { type SQL, sql } from "drizzle-orm";
import { offerVerifiedSql } from "../offers/freshness.ts";
import {
  fxLiveEnabled,
  LIVE_MAX_AGE_HOURS,
  LIVE_MAX_DEVIATION,
  MAX_RATE_AGE_DAYS,
} from "../pricing/fx.ts";
import { categoryConstraint } from "./category-source.ts";
import { colorSurfaces } from "./colors.ts";
import {
  productTitleExclusionPattern,
  productTitleRequiredPatterns,
} from "./product-title-guard.ts";
import {
  arrayParam,
  balancedScoreExpr,
  balancedScoreFactors,
  categoryHintFactor,
  relevanceScoreExpr,
} from "./ranking.ts";
import { type Requirement, relevanceSql } from "./relevance/relevance.ts";
import type { ForeignPrice } from "./result-types.ts";
import {
  currentRuleSnapshot,
  ruleRankExpr,
  ruleSplitPredicate,
  ruleSqlFor,
  TITLE_AUDIT_MIN_MAIN_IN_POOL,
  titleAuditRankExpr,
} from "./rules/guard.ts";
import { roleFitExpr, roleFitPatterns } from "./rules/role-fit.ts";
import { accessoryTitleDemotionPattern } from "./semantic/accessory-guard.ts";
import { isSafeCategoryLiteral } from "./semantic/strategy.ts";
import { noteHeadPoolSlot, recordSearchStage, timeSearchStage } from "./stage-trace.ts";
import { secondaryPattern } from "./subtype-intent.ts";
import {
  accessoryHeadMatch,
  candidateCtes,
  foldedDocumentExpr,
  foldedTitleExpr,
  headPoolKey,
  headPoolMode,
  isHeadPoolFresh,
  MAIN_SCAN_LIMIT,
  matchTokens,
  refreshHeadPoolFreshKeys,
  resolveSlotLookups,
  rootCategoryJoin,
  type SlotLookup,
  TOKEN_MATCH_THRESHOLD,
  tokenMatchGate,
  tokenMatchLateral,
} from "./text-match.ts";
import { type Department, type TypeProfile, typeFitSql } from "./type-fit.ts";
import type { QueryFilters, QueryObject } from "./types.ts";

/**
 * Metin sıralamaları. `lowest_price` (en düşük doğrulanmış fiyat) ve `best_match` (yalnız alaka,
 * fiyat çarpanı yok) karar 0202'dir; ek değerlerdir, `balanced`/`best_deal` davranışı değişmez.
 */
export type TextSort = "balanced" | "best_deal" | "lowest_price" | "best_match";

export function merchantIdsOf(filters: QueryFilters): number[] | null {
  return filters.merchant_ids && filters.merchant_ids.length > 0 ? filters.merchant_ids : null;
}

/**
 * Eşit alakada TRY teklifli ürün önde (karar 0129): yurt dışı teklifin mağaza
 * güveni bu çarpanla düşürülür. Kargo/gümrük/teslim belirsizliğinin karşılığıdır.
 */
export const FOREIGN_OFFER_TRUST_FACTOR = 0.8;

/**
 * Karar 0299 (`SEARCH_QUALITY_V2=on`): mağaza kökeni alakayı ezmesin. Yurt dışı çarpanı 0.95'e iner:
 * yalnız (neredeyse) eşit alakada TRY teklif önde kalır; belirgin alaka farkı kökene baskın gelir.
 */
export const FOREIGN_OFFER_TRUST_FACTOR_V2 = 0.95;
/** Fiyat sekmesinde bu alakanın altındaki ürünler ucuzluğa bakılmadan sona gider (karar 0299). */
export const LOWEST_PRICE_RELEVANCE_FLOOR = 0.75;

export function searchQualityV2(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env.SEARCH_QUALITY_V2?.trim().toLowerCase() === "on";
}

/**
 * Yaklaşık TRY için en güncel TCMB döviz satış kuru, para birimi başına
 * (`pricing/fx.ts` ile aynı kural: `MAX_RATE_AGE_DAYS`'ten eski kur kullanılmaz,
 * kur uydurulmaz).
 */
function fxCte(live: boolean): SQL {
  if (!live) {
    return sql`
    fx AS (
      SELECT DISTINCT ON (f.base) f.base, f.rate, f.effective_date,
        NULL::timestamptz AS fx_at, 'tcmb'::text AS fx_source
      FROM fx_rate f
      WHERE f.source = 'tcmb' AND f.quote = 'TRY' AND f.rate_kind = 'forex_selling'
        AND f.effective_date >= (now() AT TIME ZONE 'UTC')::date - ${MAX_RATE_AGE_DAYS}::int
        AND f.effective_date <= (now() AT TIME ZONE 'UTC')::date
      ORDER BY f.base, f.effective_date DESC
    )
  `;
  }
  // Karar 0255: canli kur YALNIZCA son TCMB bultenden yeniyse (bulten ~12:30 UTC) ve
  // TCMB'den %3'ten fazla sapmiyorsa secilir; aksi halde TCMB. Kayit bozuk olsa da
  // gecerli kuru ezemez (ingest ayni kurallarla zaten reddeder).
  return sql`
    fx_tcmb AS (
      SELECT DISTINCT ON (f.base) f.base, f.rate, f.effective_date
      FROM fx_rate f
      WHERE f.source = 'tcmb' AND f.quote = 'TRY' AND f.rate_kind = 'forex_selling'
        AND f.effective_date >= (now() AT TIME ZONE 'UTC')::date - ${MAX_RATE_AGE_DAYS}::int
        AND f.effective_date <= (now() AT TIME ZONE 'UTC')::date
      ORDER BY f.base, f.effective_date DESC
    ),
    fx_live_latest AS (
      SELECT DISTINCT ON (l.base) l.base, l.rate, l.effective_at
      FROM fx_rate_live l
      WHERE l.source = 'exchangerate_dev' AND l.quote = 'TRY'
        AND l.effective_at >= now() - make_interval(hours => ${LIVE_MAX_AGE_HOURS}::int)
        AND l.effective_at <= now() + interval '5 minutes'
      ORDER BY l.base, l.effective_at DESC
    ),
    fx AS (
      SELECT b.base,
        CASE WHEN l.base IS NOT NULL THEN l.rate ELSE t.rate END AS rate,
        CASE WHEN l.base IS NOT NULL THEN (l.effective_at AT TIME ZONE 'UTC')::date
             ELSE t.effective_date END AS effective_date,
        l.effective_at AS fx_at,
        CASE WHEN l.base IS NOT NULL THEN 'exchangerate_dev' ELSE 'tcmb' END AS fx_source
      FROM (SELECT base FROM fx_tcmb UNION SELECT base FROM fx_live_latest) b
      LEFT JOIN fx_tcmb t ON t.base = b.base
      LEFT JOIN fx_live_latest l ON l.base = b.base
        AND (t.base IS NULL OR (
          l.effective_at > ((t.effective_date::timestamp + interval '12 hours 30 minutes') AT TIME ZONE 'UTC')
          AND abs(l.rate - t.rate) / t.rate <= ${LIVE_MAX_DEVIATION}::numeric))
    )
  `;
}

/**
 * `best_offer`: urun basina en dusuk fiyatli aktif teklif, YALNIZCA sinirli bir
 * aday kumesi icin (`productIds`: metin aramasinin `cand`i, benzerlik kenarlari,
 * gorsel adaylar) ya da tek urun icin (`onlyProductId`, tani). Tum teklif tablosu
 * hicbir aramada taranmaz (karar 0129; eski metinsiz yol 2,8M teklifi tarardi).
 *
 * Karar 0129: TRY teklif her zaman once secilir. Yalnizca yurt disi teklifi olan
 * urunde `current_price` TCMB kuruyla YAKLASIK kurustur (numeric, float yok,
 * yarim yukari); orijinal tutar `original_price`/`original_currency`, kur tarihi
 * `fx_date` olarak tasinir. Guncel kur yoksa yurt disi teklif YINE secilir (karar 0132):
 * `current_price` NULL kalir (kur uydurulmaz, USD kurus gibi okunmaz), kart tutari kendi
 * para birimiyle gosterir; TL fiyat suzgeci ve TL siralamasi onu almaz.
 */
export function bestOfferCte(
  inStockOnly: boolean,
  merchantIds: number[] | null,
  onlyProductId: number | null,
  productIds: SQL | null = null,
  live: boolean = fxLiveEnabled(),
): SQL {
  const only = onlyProductId === null ? sql`` : sql`AND o.product_id = ${onlyProductId}`;
  const scoped = productIds === null ? sql`` : sql`AND ${productIds}`;
  const merchantFilter = sql`(${arrayParam(merchantIds)}::bigint[] IS NULL OR o.merchant_id = ANY(${arrayParam(merchantIds)}::bigint[]))`;
  const priceTry = sql`(CASE WHEN o.currency = 'TRY' THEN o.current_price
                         ELSE round(o.current_price * fx.rate)::bigint END)`;
  const stockTier = sql`offer_stock_tier(o.in_stock, o.attributes_raw ->> 'stock_state')`;
  // Secim toplami: TRY'de kargo dahil; yurt disinda kargo bilinmez, kurla cevrilen urun tutari (0415).
  const pickTotal = sql`(CASE WHEN o.currency = 'TRY'
        THEN offer_total(o.current_price, o.shipping_cost, o.free_shipping_threshold)
        ELSE round(o.current_price * fx.rate)::bigint END)`;
  return sql`
    ${fxCte(live)},
    best_offer AS (
      SELECT DISTINCT ON (o.product_id)
        o.product_id, o.id AS offer_id, ${priceTry} AS current_price, o.in_stock, ${stockTier} AS stock_tier, o.merchant_id,
        m.trust_score, m.name AS merchant_name,
        (o.currency <> 'TRY') AS is_foreign,
        o.current_price AS original_price, o.currency AS original_currency,
        fx.effective_date::text AS fx_date,
        to_char(fx.fx_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS fx_at,
        fx.fx_source AS fx_source
      FROM offer o
      JOIN merchant m ON m.id = o.merchant_id
      LEFT JOIN fx ON o.currency <> 'TRY' AND fx.base = o.currency
      WHERE o.product_id IS NOT NULL
        AND o.is_active AND m.is_active
        -- Karar 0156: beslemede uzun suredir gorulmeyen teklifin fiyati guncel gibi secilmez.
        -- Politikasi olmayan beslemenin (ve beslemesiz) teklifi her zaman dogrulanmistir.
        AND ${offerVerifiedSql("o")}
        AND (o.currency = 'TRY' OR o.current_price > 0)
        AND ${merchantFilter}
        -- "Stokta olanlar": stok bildirmeyen kaynak (stock_state=unknown, karar 0118) dogrulanmis
        -- stok sayilmaz; filtre kapaliyken (varsayilan) urun gizlenmez.
        AND (NOT ${inStockOnly} OR (o.in_stock
             AND (o.attributes_raw ->> 'stock_state') IS DISTINCT FROM 'unknown'))
        ${only}
        ${scoped}
      -- TRY once; sonra stok grubu, kargo dahil toplam, guven (karar 0415; urun sayfasiyla ayni).
      -- Yurt disinda kurla cevrilebilen once (kursuz tutar NULL, sona). Gosterilen tutar kargo harictir.
      ORDER BY o.product_id, (o.currency <> 'TRY'), ${stockTier}, ${pickTotal} ASC NULLS LAST,
               m.trust_score DESC, o.id
    )
  `;
}

/** Yurt disi teklifte guveni `FOREIGN_OFFER_TRUST_FACTOR` ile dusurulmus guven. */
function originAdjustedTrust(): SQL {
  const factor = searchQualityV2() ? FOREIGN_OFFER_TRUST_FACTOR_V2 : FOREIGN_OFFER_TRUST_FACTOR;
  return sql`(bo.trust_score * CASE WHEN bo.is_foreign THEN ${factor}::numeric ELSE 1 END)`;
}

/** Kart icin best_offer'in yurt disi kolonlari (`foreignPriceOf` okur). */
export const BEST_OFFER_ORIGIN_COLUMNS = sql`bo.is_foreign, bo.original_price, bo.original_currency, bo.fx_date, bo.fx_at, bo.fx_source, bo.merchant_name`;

/** `BEST_OFFER_ORIGIN_COLUMNS` satir tipi (LEFT JOIN'de hepsi null olabilir). */
export interface OriginColumns {
  is_foreign: boolean | null;
  original_price: string | null;
  original_currency: string | null;
  /** YYYY-MM-DD (SQL'de metne cevrilir: surucu tarih saat dilimine kaymasin); kur yoksa null. */
  fx_date: string | null;
  /** Canli kur (karar 0255): kur gozlem zamani (ISO, UTC) ve kaynak; TCMB'de at null. */
  fx_at?: string | null;
  fx_source?: string | null;
  /** Secilen teklifin magazasi (kartta kaynak magaza). */
  merchant_name: string | null;
}

/** Karar 0129: secilen teklif yurt disiysa orijinal tutar ve kur tarihi. */
export function foreignPriceOf(row: OriginColumns): ForeignPrice | undefined {
  if (!row.is_foreign || row.original_price === null || !row.original_currency) {
    return undefined;
  }
  return {
    originalMinor: Number(row.original_price),
    currency: row.original_currency.trim(),
    fxDate: row.fx_date ?? null,
    // Yalniz canli kurda eklenir: TCMB sonucunun sekli degismez (karar 0255).
    ...(row.fx_source === "exchangerate_dev" && row.fx_at
      ? { fxAt: row.fx_at, fxSource: "exchangerate_dev" as const }
      : {}),
  };
}

/**
 * Ayni gorseli tasiyan sonuclardan yalnizca en yuksek skorlusu (0029).
 * Normod'da 16 kumas rengi tek fotografi paylasiyor: kullaniciya ayni resmi
 * 16 kez gostermek 24'luk listeyi doldurur ama bilgi eklemez. Urun modeli
 * degismez (renk hala kanonik, 0005); yalnizca liste cesitlenir. Gorseli
 * olmayan urunler kendi basina bir gruptur.
 */
export function imageRanked(scored: SQL): SQL {
  return sql`
      SELECT x.*, row_number() OVER (
        -- COLLATE "C": URL'ler bayt olarak karsilastirilir; yerel duyarli
        -- siralama 4 bin satirda ~70 ms suruyordu (olculdu).
        PARTITION BY COALESCE(x.primary_image_url, x.id::text) COLLATE "C"
        ORDER BY x.score DESC, x.id ASC
      ) AS image_rank
      FROM ${scored} x
  `;
}

export function distinctImage(scored: SQL): SQL {
  return sql`
    SELECT * FROM (${imageRanked(scored)}) ranked WHERE ranked.image_rank = 1
  `;
}

/** Filtre kosullarinin adlari; tani her birini ayri degerlendirir. */
export type FilterPredicateName =
  | "category"
  | "color"
  | "price_min"
  | "price_max"
  | "size"
  | "brand_include"
  | "brand_exclude";

/**
 * docs/search.md filtre tablosu: her alan bir indekse karsilik gelir.
 * Sirasi ve icerigi `buildFilterClause` ile aynidir (o bunlarin AND'idir).
 */
export function filterPredicates(filters: QueryFilters): { name: FilterPredicateName; sql: SQL }[] {
  const categoryPath = filters.category_path ?? null;
  const colors = filters.color && filters.color.length > 0 ? filters.color : null;
  const priceMin = filters.price_min ?? null;
  const priceMax = filters.price_max ?? null;
  const sizeNorm = filters.size_norm ?? null;
  const brandInclude =
    filters.brand_include && filters.brand_include.length > 0 ? filters.brand_include : null;
  const brandExclude =
    filters.brand_exclude && filters.brand_exclude.length > 0 ? filters.brand_exclude : null;
  const inStockOnly = filters.in_stock_only ?? false;

  return [
    {
      name: "category",
      sql: sql`(${categoryPath}::text IS NULL OR c.path = ${categoryPath} OR c.path LIKE ${categoryPath} || '/%')`,
    },
    {
      name: "color",
      sql: sql`(${arrayParam(colors)}::text[] IS NULL OR p.color = ANY(${arrayParam(colors)}::text[]))`,
    },
    // Kartta GOSTERILEN fiyat `best_offer.current_price`'tir (magaza/stok filtresine gore
    // en ucuz teklif). `p.min_price` tum aktif tekliflerin en dusugudur; magaza ya da stok
    // filtresi aciksa gosterilen fiyattan ayrisir ve kullanici 200 TL ustu filtrelese de
    // 100 TL'lik gizli bir teklif yuzunden 500 TL'lik karti gorurdu.
    {
      name: "price_min",
      sql: sql`(${priceMin}::bigint IS NULL OR bo.current_price >= ${priceMin})`,
    },
    {
      name: "price_max",
      sql: sql`(${priceMax}::bigint IS NULL OR bo.current_price <= ${priceMax})`,
    },
    {
      name: "size",
      sql: sql`(${sizeNorm}::text IS NULL OR EXISTS (
      SELECT 1 FROM offer_variant ov
      WHERE ov.offer_id = bo.offer_id AND ov.size_norm = ${sizeNorm}
        AND (NOT ${inStockOnly} OR ov.in_stock)
    ))`,
    },
    {
      name: "brand_include",
      sql: sql`(${arrayParam(brandInclude)}::text[] IS NULL OR b.name_norm = ANY(${arrayParam(brandInclude)}::text[]))`,
    },
    {
      name: "brand_exclude",
      sql: sql`(${arrayParam(brandExclude)}::text[] IS NULL OR b.name_norm IS NULL OR NOT (b.name_norm = ANY(${arrayParam(brandExclude)}::text[])))`,
    },
  ];
}

export function buildFilterClause(filters: QueryFilters): SQL {
  return sql.join(
    filterPredicates(filters).map((predicate) => predicate.sql),
    sql`\n    AND `,
  );
}

/** Metin kapisinin slotlari: onbellekteki eski satirlarda `text_slots` yoktur. */
export function textSlotsOf(query: QueryObject): string[][] {
  return query.text_slots ?? matchTokens(query.unparsed).map((token) => [token]);
}

/**
 * Metin kosulu (docs/decisions/0029). Ayristiricinin filtreye cevirdigi
 * kelimeler (fiyat, beden, renk, marka) `unparsed`'ta yoktur; kapi yalnizca
 * geriye kalan metne uygulanir. Metin yoksa kapi ve LATERAL yoktur.
 *
 * `ctes`: sinirli aday kumesi (`cand`, karar 0129); `products` onu urunle
 * birlestirir. Metin olsun olmasin her sorgu `cand` uzerinden gecer.
 */
/**
 * Karar 0236: tek slotlu, bulaniksiz bas isim kosulunun havuz anahtari. Iz varsa (gece isi) kosul
 * kaydedilir; havuz yalniz `SEARCH_HEAD_POOL=on` iken okunur.
 */
function headPoolKeyFor(
  slots: readonly string[][],
  lookups: readonly SlotLookup[],
  fuzzy: boolean,
  demotedPattern: string | null,
): string | null {
  const slot = slots.length === 1 ? slots[0] : undefined;
  if (fuzzy || !slot) return null;
  const key = headPoolKey(slot, lookups[0]);
  noteHeadPoolSlot({
    key,
    slot: [...slot],
    lookup: lookups[0]
      ? { brandIds: [...lookups[0].brandIds], categoryIds: [...lookups[0].categoryIds] }
      : undefined,
    demotedPattern,
  });
  return headPoolMode() === "on" && isHeadPoolFresh(key) ? key : null;
}

export function textMatch(
  query: QueryObject,
  tokenThreshold?: number,
  candidateLimit?: number,
  bestDeal = false,
  lookups: readonly SlotLookup[] = [],
  department: Department | null = null,
): {
  slots: string[][];
  ctes: SQL;
  products: SQL;
  lateral: SQL;
  gate: SQL;
  relevance: SQL;
} {
  const slots = textSlotsOf(query);
  const fuzzy = tokenThreshold !== undefined && tokenThreshold < TOKEN_MATCH_THRESHOLD;
  const rules = ruleSqlFor(query.text, query.product_role);
  // Karar 0262: aksesuar sorgusunda paket icerigi / baska urun hedefi basliklarin alakasi dusurulur.
  const fitPatterns = rules ? roleFitPatterns(rules.plan, currentRuleSnapshot()) : null;
  // Karar 0351: renk karsiliklari ("siyah" ~ "black") milyonlarca basliga yayilir. 3+ slotta "bir eksik"
  // dali rengi zaten atlar; karsilik yalniz kapida ve siralamada sayilir (aday taramasi 2-7 sn uzuyordu, olculdu).
  const candidateSlots =
    slots.length >= 3
      ? slots.map((slot) => (colorSurfaces(slot[0] ?? "").length > 0 ? slot.slice(0, 1) : slot))
      : slots;
  const ctes = candidateCtes(candidateSlots, query.filters, {
    limit: candidateLimit,
    bestDeal,
    pricedOnly: query.candidate_scope === "priced",
    ...(query.candidate_scope === "bounded" || rules ? { mainScanLimit: MAIN_SCAN_LIMIT } : {}),
    fuzzy,
    lookups,
    departmentIds: department?.categoryIds,
    excludedTitlePattern: productTitleExclusionPattern(query.text),
    // Karar 0225: `SEARCH_RULES_MODE=on` iken kural seti (tur bagli, olumsuzluk, DE); degilse 0197 deseni.
    ...(rules
      ? { demotedTitlePredicate: ruleSplitPredicate(rules), excludedTitlePredicate: rules.exclude }
      : { demotedTitlePattern: accessoryTitleDemotionPattern(query.text, query.product_role) }),
    requiredTitlePatterns: productTitleRequiredPatterns(query.text),
    // Karar 0236: yalniz tek slotlu, bulaniksiz bas isim sorgusu havuzdan okunabilir.
    headPoolKey: headPoolKeyFor(
      slots,
      lookups,
      fuzzy,
      accessoryTitleDemotionPattern(query.text, query.product_role),
    ),
  });
  // Aday basina birincil anahtar okumasi zorlanir (`OFFSET 0` alt sorguyu duzlestirmeyi engeller). Duz
  // JOIN'de planlayici, `distinctImage` penceresinin gorsel sirasini bedavaya almak icin TUM `product`
  // tablosunu (14,5M) `product_brand_idx` ile tarayip adaylarla suzuyordu (`enable_seqscan=off` altinda);
  // "laptop" (126 bin eslesme, ~1,4 bin aday) 90 sn+ -> 1,2 sn (uretimde olculdu, 30 Kas 2026).
  const products = sql`cand ca CROSS JOIN LATERAL (SELECT p0.* FROM product p0 WHERE p0.id = ca.id OFFSET 0) p`;
  if (slots.length === 0) {
    return { slots, ctes, products, lateral: sql``, gate: sql`TRUE`, relevance: sql`1.0` };
  }
  const document = foldedDocumentExpr(sql`p.title`, sql`b.name`, sql`p.color`, sql`rc.name`);
  const gate = tokenMatchGate(slots, tokenThreshold);
  const relevance = fitPatterns ? sql`(tm.rel * ${roleFitExpr(fitPatterns)})` : sql`tm.rel`;
  // Karar 0353: bolumdeki urun sorguyu kategorisiyle karsilar; basliginda "giyim" yazmasi gerekmez.
  const member = department?.categoryIds.length
    ? sql`COALESCE(p.category_id = ANY(${sql.param([...department.categoryIds])}::bigint[]), FALSE)`
    : null;
  return {
    slots,
    ctes,
    products,
    lateral: sql`${rootCategoryJoin(sql`c.path`)} ${tokenMatchLateral(slots, document, tokenThreshold)}`,
    gate: member ? sql`(${member} OR ${gate})` : gate,
    relevance: member
      ? sql`(CASE WHEN ${member} THEN 1.0::double precision ELSE ${relevance} END)`
      : relevance,
  };
}

/**
 * Aday sorgusunu (`cand`) iceren bir ifadeyi indeksli planla calistirir (karar 0129).
 *
 * Aday dallari `... LIMIT 1000` bicimindedir. Planlayici trigram yuklemlerinin
 * seciciligini bilemez (pg_trgm sabit tahmin verir) ve LIMIT'e guvenerek sirali
 * taramayi secer: eslesmesi olmayan bolumde (or. yurt disi ilanlarda "canta")
 * 3,77M satir tek tek denetlenir (olculdu: 39 sn; indeksle 78 ms). `enable_seqscan`
 * yalnizca bu islemde kapatilir (`set_config(..., true)`), islem bitince duser;
 * havuzdaki baglantiya sizmaz. Cagiran zaten bir islemdeyse (sohbet aramasi,
 * bulanik adim) ayar o islemin sonuna kadar surer; oradaki sorgular da ayni indeksli
 * arama sorgularidir. Kucuk tablolarda (marka, kategori) baska yol olmadigi icin
 * sirali tarama yine kullanilir.
 *
 * `jit` de ayni islemde kapatilir (karar 0156 eki): `enable_seqscan = off` altinda kucuk bir
 * tablodaki zorunlu sirali tarama (or. `feed_source`, 17 satir) 1e10 ceza maliyeti alir ve
 * toplam plan maliyetini JIT esiginin ustune tasir; 17-60 ms'lik aday sorgusu ~600 ms
 * JIT derlemesine donusuyordu (uretimde olculdu). Bu sorgular kisa ve indeksli, JIT kazandirmaz.
 */
export async function withCandidatePlan<T>(
  db: Database,
  query: QueryObject,
  fn: (tx: Database, lookups: SlotLookup[]) => Promise<T>,
): Promise<T> {
  const requested = performance.now();
  return db.transaction(async (tx) => {
    // F0a olcumu: iz yoksa etkisiz (havuz bekleme + BEGIN ya da ic islemde savepoint).
    recordSearchStage("db_acquire", performance.now() - requested);
    const lookups = await timeSearchStage("lookups", () =>
      resolveSlotLookups(
        tx as unknown as Database,
        textSlotsOf(query),
        sql`concat(set_config('enable_seqscan', 'off', true), set_config('jit', 'off', true))`,
      ),
    );
    // Karar 0236 eki: bayrak aciksa taze havuz anahtarlari (5 dk surec onbellegi).
    await refreshHeadPoolFreshKeys(tx as unknown as Database);
    return fn(tx as unknown as Database, lookups);
  });
}

/** `best_offer`in kapsami: yalnizca aday kumesi. */
export const CANDIDATE_OFFER_SCOPE = sql`o.product_id IN (SELECT id FROM cand)`;

/**
 * `WITH cand.., best_offer AS (...), scored AS (...)`: kapidan gecen her aday ve
 * skoru. `explain` yalnizca tanida: skor carpanlarini ayri kolon olarak da
 * secer (`f_relevance`, `f_trust`, `f_stock`, `f_price`). `/ara` bunu
 * `false` ile cagirir; SQL'i tanidan once ne ise odur.
 */
export function scoredCtes(
  query: QueryObject,
  sort: TextSort,
  explain = false,
  tokenThreshold?: number,
  candidateLimit?: number,
  lookups: readonly SlotLookup[] = [],
  typeProfile: TypeProfile | null = null,
  /** Karar 0370: verilirse kesin celiskiler (kategori, renk) satirlar siralanmadan once elenir. */
  requirement: Requirement | null = null,
): SQL {
  const merchantIds = merchantIdsOf(query.filters);
  const inStockOnly = query.filters.in_stock_only ?? false;
  const text = textMatch(
    query,
    tokenThreshold,
    candidateLimit,
    sort === "best_deal",
    lookups,
    typeProfile?.department ?? null,
  );
  // Karar 0197: ana urun sorgusunda aksesuar basligi siralamada ayri bir kademe olarak alta iner (fiyat/skor onu one cikarmaz).
  const rules = ruleSqlFor(query.text, query.product_role);
  // Karar 0261: cevrimdisi baslik turu denetimi (yalniz `TITLE_AUDIT_MODE=on`, tam cihaz sorgusu) kademe-2 ekler.
  const auditRank = rules ? titleAuditRankExpr(rules) : null;
  const accessoryRank = rules
    ? auditRank
      ? sql`GREATEST(${ruleRankExpr(rules)}, ${auditRank})`
      : ruleRankExpr(rules)
    : accessoryRankColumn(accessoryTitleDemotionPattern(query.text, query.product_role));
  // Karar 0351: urun turu denetimi butun metin adimlarinda aynidir.
  const typeFit = typeProfile ? typeFitSql(typeProfile, sql`p.title`, sql`c.path`) : null;
  const relevant = requirement
    ? relevanceSql(requirement, { title: sql`p.title`, path: sql`c.path`, brand: sql`b.name` })
    : null;
  const baseRank = typeFit ? typeFit.rank : sql`0::int`;
  const typeRank = relevant ? sql`GREATEST(${baseRank}, ${relevant.rank})` : baseRank;
  const baseGate = typeFit ? sql`AND NOT ${typeFit.drop}` : sql``;
  const typeGate = relevant ? sql`${baseGate} AND NOT ${relevant.drop}` : baseGate;
  const secondary = secondaryPattern(query.secondary_terms);
  const intentRank =
    secondary === null
      ? sql`0::int`
      : sql`(CASE WHEN ${foldedTitleExpr(sql`p.title`)} ~ ${secondary} THEN 1 ELSE 0 END)::int`;
  // Karar 0225 kosullu eleme: havuzda yeterli ana urun varsa kademe-2 satirlari `scored`'dan duser.
  const ruleConditional =
    rules?.conditional && rules.minMainInPool !== null ? rules.minMainInPool : null;
  const conditional =
    auditRank === null
      ? ruleConditional
      : Math.min(ruleConditional ?? TITLE_AUDIT_MIN_MAIN_IN_POOL, TITLE_AUDIT_MIN_MAIN_IN_POOL);
  const scoredName = sql.raw(conditional === null ? "scored" : "scored_base");
  const conditionalTail =
    conditional === null
      ? sql``
      : sql`,
    scored AS (
      SELECT * FROM scored_base
      WHERE NOT (accessory_rank = 2
                 AND (SELECT count(*) FROM scored_base WHERE accessory_rank = 0) >= ${conditional})
    )`;
  // "En iyi fiyat" sekmesi de ayni metin kapisindan gecer: alakasiz ama
  // indirimli bir urun bu sekmede de one cikmamali.
  if (sort === "best_deal") {
    const extra = explain ? sql`, ${text.relevance}::double precision AS f_relevance` : sql``;
    return sql`
    WITH ${text.ctes},
    ${bestOfferCte(inStockOnly, merchantIds, null, CANDIDATE_OFFER_SCOPE)},
    ${scoredName} AS (
      SELECT p.id, p.public_id, p.slug, p.title, p.primary_image_url,
             b.name AS brand_name, c.path AS category_path,
             bo.current_price, bo.in_stock, bo.stock_tier, bo.trust_score,
             pps.current_percentile, pps.list_price_inflated, p.offer_count,
             ${BEST_OFFER_ORIGIN_COLUMNS},
             (100 - COALESCE(pps.current_percentile, 100))::double precision AS score,
             ${accessoryRank} AS accessory_rank,
             ${typeRank} AS type_rank,
             ${intentRank} AS intent_rank${extra}
      FROM ${text.products}
      JOIN best_offer bo ON bo.product_id = p.id
      JOIN product_price_stats pps ON pps.product_id = p.id
      LEFT JOIN brand b ON b.id = p.brand_id
      LEFT JOIN category c ON c.id = p.category_id
      ${text.lateral}
      -- Fiyat yuzdeligi TRY gecmisidir; yurt disi teklif "en iyi fiyat" sekmesine girmez (0129).
      WHERE pps.list_price_inflated = FALSE AND NOT bo.is_foreign
        AND ${buildFilterClause(query.filters)}
        AND ${text.gate}
        ${typeGate}
    )${conditionalTail}
  `;
  }

  const inputs = [
    text.relevance,
    originAdjustedTrust(),
    sql`bo.in_stock`,
    sql`pps.current_percentile`,
  ] as const;
  // Karar 0190: tahmin edilen kategori yalniz carpan; yol guvenli bicimde degilse uygulanmaz.
  const hint = categoryConstraint(query.filters).softPath;
  const hintFactor = categoryHintFactor(hint !== null && isSafeCategoryLiteral(hint) ? hint : null);
  // `best_match`: fiyat çarpanı yok; diğerlerinde dengeli skor (karar 0202).
  const baseScore =
    sort === "best_match"
      ? relevanceScoreExpr(inputs[0], inputs[1], inputs[2])
      : balancedScoreExpr(...inputs);
  const score = sql`(${baseScore} * ${hintFactor})`;
  let extra = sql``;
  if (explain) {
    const f = balancedScoreFactors(...inputs);
    extra = sql`,
             ${f.relevance}::double precision AS f_relevance,
             ${f.trust}::double precision AS f_trust,
             ${f.stock}::double precision AS f_stock,
             ${f.price}::double precision AS f_price`;
  }
  return sql`
    WITH ${text.ctes},
    ${bestOfferCte(inStockOnly, merchantIds, null, CANDIDATE_OFFER_SCOPE)},
    ${scoredName} AS (
      SELECT p.id, p.public_id, p.slug, p.title, p.primary_image_url,
             b.name AS brand_name, c.path AS category_path,
             bo.current_price, bo.in_stock, bo.stock_tier, bo.trust_score,
             pps.current_percentile, pps.list_price_inflated, p.offer_count,
             ${BEST_OFFER_ORIGIN_COLUMNS},
             ${score} AS score,
             -- Karar 0205: fiyat sıralaması kartta gösterilen tutardır (current_price: TRY ya da TCMB
             -- kuruyla çevrilmiş yaklaşık TL; kur eskiyse/yoksa NULL). Belirsiz fiyat (kur yok, sıfır ya da
             -- negatif) NULL kalır ve sona gider; hiçbir koşulda en ucuz sayılmaz.
             (CASE WHEN bo.current_price > 0 THEN bo.current_price END) AS sort_price,
             (CASE WHEN ${text.relevance} >= ${LOWEST_PRICE_RELEVANCE_FLOOR} THEN 0 ELSE 1 END)::int AS rel_tier,
             ${accessoryRank} AS accessory_rank,
             ${typeRank} AS type_rank,
             ${intentRank} AS intent_rank${extra}
      FROM ${text.products}
      JOIN best_offer bo ON bo.product_id = p.id
      LEFT JOIN product_price_stats pps ON pps.product_id = p.id
      LEFT JOIN brand b ON b.id = p.brand_id
      LEFT JOIN category c ON c.id = p.category_id
      ${text.lateral}
      WHERE ${buildFilterClause(query.filters)}
        AND ${text.gate}
        ${typeGate}
    )${conditionalTail}
  `;
}

/** 1 = aksesuar gibi gorunen baslik (yalniz ana urun sorgusunda), 0 = diger. */
function accessoryRankColumn(pattern: string | null): SQL {
  return pattern === null
    ? sql`0::int`
    : sql`(CASE WHEN ${accessoryHeadMatch(pattern)} THEN 1 ELSE 0 END)::int`;
}

/** Son siralama; `row_number()` ile tanida da ayni ifade kullanilir. */
export function finalOrder(sort: TextSort): SQL {
  if (sort === "best_deal") {
    return sql`s.accessory_rank ASC, s.type_rank ASC, s.intent_rank ASC, s.current_percentile ASC NULLS LAST, s.id ASC`;
  }
  if (sort === "lowest_price") {
    // Karar 0202/0205: ana ürün kademesi, stokta olanlar önce, sonra kartta gösterilen en düşük TL
    // fiyatı (belirsiz fiyat sonda); aynı fiyatta kesin TRY teklifi yaklaşık çevrilmişin önünde, sonra skor.
    if (searchQualityV2()) {
      return sql`s.accessory_rank ASC, s.type_rank ASC, s.intent_rank ASC, s.rel_tier ASC, s.stock_tier ASC, s.sort_price ASC NULLS LAST, s.is_foreign ASC NULLS LAST, s.score DESC, s.id ASC`;
    }
    return sql`s.accessory_rank ASC, s.type_rank ASC, s.intent_rank ASC, s.stock_tier ASC, s.sort_price ASC NULLS LAST, s.is_foreign ASC NULLS LAST, s.score DESC, s.id ASC`;
  }
  return sql`s.accessory_rank ASC, s.type_rank ASC, s.intent_rank ASC, s.score DESC, s.id ASC`;
}
