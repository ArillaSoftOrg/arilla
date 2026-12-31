/**
 * Yapay zekasiz arama fallback'inin sozlesmesi (docs/decisions/0066).
 *
 * UI -> `searchWithFallback` -> `SearchProvider` -> siralanmis sonuc. Bu dosya
 * saglayicidan bagimsizdir: PostgreSQL'e ozgu hicbir sey (SQL, GUC, trigram
 * esigi) burada gecmez. Bugun saglayici `postgres-provider.ts`; ileride bir
 * OpenSearch saglayicisi ayni `SearchProvider`i uygular, pipeline ve UI
 * degismez.
 */
import type { SearchResultItem } from "../result-types.ts";
import type { QueryFilters, SearchConstraints, SortMode } from "../types.ts";

/**
 * Saglayicinin anlamasi gereken sorgu. `slots` metin kapisidir: her slot bir
 * alternatif listesi (es anlamlilar/takma adlar), SON slot bas isimdir.
 */
export interface SearchQuery {
  /** Ham sorgu metni; yalnizca tam-metin motorlari icin ipucu. */
  text: string;
  slots: string[][];
  filters: QueryFilters;
  sort: SortMode;
  limit: number;
  offset: number;
  /** Yazim hatasina tolerans: saglayici kendi bulanik eslesme mekanizmasini kullanir. */
  fuzzy: boolean;
  /**
   * Bu adimin sorgu butcesi (ms). Verilirse saglayici adimi kendi savepoint'inde bu sinirla
   * calistirir; asilirsa HATA FIRLATMAZ, bos sayfa ve `timedOut` doner (istegin kalani surer).
   */
  budgetMs?: number | undefined;
  /**
   * `"priced"`: yalniz fiyatli (teklifi olan) urunler aday olur. Yavas bir exact sorgunun zaman asimindan sonra
   * saglayici bunu kendisi dener; sonuc eksik kumedir (`partial`), bos sayfa degil (karar 0216).
   * `"bounded"`: ana urun dali sinirli sayida satir inceler (karar 0305); cagiran istek duzeyinde secer.
   */
  scope?: "priced" | "bounded" | undefined;
  /** Karar 0370: ozgun sorgunun zorunlu kriterleri; gevsetilen adimlar bunlari degistirmez. */
  origin?: SearchConstraints | undefined;
  /** Karar 0370: onceki sayfanin `nextCursor`u. */
  cursor?: number | undefined;
}

export interface ProviderPage {
  /** `budgetMs` asildi: adim atlandi, `items` bos. */
  timedOut?: boolean;
  /** Tam sorgu zaman asimina ugradi; `items` yalniz fiyatli urunlerden olusan eksik kume (karar 0216). */
  partial?: boolean;
  items: SearchResultItem[];
  /** Saglayicinin bildirdigi toplam (sayfalamadan once). */
  total: number;
  /** Karar 0129: `total` bir alt sinirdir (aday kumesi sinira ulasti). */
  totalCapped?: boolean;
  /** Karar 0370: sonraki sayfanin ham aday konumu. */
  nextCursor?: number | null;
}

export interface SearchProvider {
  readonly name: string;
  search(query: SearchQuery): Promise<ProviderPage>;
}

/** Fallback adimlari; `trace.stage` bunlardan biridir. */
export type SearchStageId =
  | "exact"
  | "alias"
  | "fuzzy"
  | "variant_relaxed"
  | "family"
  | "qualifier_relaxed"
  | "head_only"
  | "constraint_relaxed"
  | "related";

/** Gevsetilen kisit; yalnizca dahili (kullaniciya soylenmez). */
export type Relaxation = `token:${string}` | "color" | "size" | "category" | "typo" | "alias";

export type MatchTier = "exact" | "close" | "related";

export interface MatchInfo {
  tier: MatchTier;
  /** 0..1; sonuc ne kadar yakin. */
  score: number;
  stage: SearchStageId;
  relaxed: Relaxation[];
  /** Sorguda olup urunde bulunmayan tokenlar. */
  missing: string[];
}

export interface RankedSearchItem extends SearchResultItem {
  match: MatchInfo;
}

/**
 * - `results`: gercek eslesme(ler) var; arayuz "Sonuclar" der.
 * - `fallback`: gercek eslesme yok, guvenilir yakin sonuclar var.
 * - `empty`: esigi gecen hicbir sey yok; alakasiz urun gostermeyiz.
 */
export type SearchOutcomeMode = "results" | "fallback" | "empty";

export type FallbackReason = "no_exact_match" | "no_candidates";

/**
 * Gozlemlenebilirlik. `queryNorm` sorgu metnidir: kisisel veri icerebilir, bu
 * yuzden bu nesne loglanmaz; log icin `formatTraceForLog` yalnizca sayi ve
 * sabit kodlari yazar.
 */
export interface SearchTrace {
  queryNorm: string;
  provider: string;
  stage: SearchStageId;
  stagesTried: SearchStageId[];
  mode: SearchOutcomeMode;
  resultCount: number;
  fallbackReason: FallbackReason | null;
  relaxed: Relaxation[];
  latencyMs: number;
  /** Sure butcesi doldu: kalan gevsetme adimlari denenmedi. */
  truncated: boolean;
  /** Karar 0346: ilk (tam) arama kesilmeden bitti mi. Yoksa bilinmiyor sayilir. */
  exactCompleted?: boolean;
  /** Karar 0346: sure yuzunden kesilen ya da hic denenmeyen adimlar. */
  cutStages?: SearchStageId[];
}

export interface FallbackSearchOutcome {
  mode: SearchOutcomeMode;
  items: RankedSearchItem[];
  /** `results` modunda sayfalama toplami; digerlerinde `items.length`. */
  total: number;
  /** Karar 0129: `total` bir alt sinirdir ("1.000+ sonuc"). */
  totalCapped?: boolean;
  sort: SortMode;
  trace: SearchTrace;
  /** Karar 0370: sonraki sayfanin ham aday konumu; `null`: aday kalmadi. */
  nextCursor?: number | null;
}
