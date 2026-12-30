/**
 * Sorgu nesnesi. Uc giris noktasi (metin, gorsel, link) buraya cikar.
 * Sozlesme: docs/search.md.
 */

export type Intent = "exact" | "same_cheaper" | "similar_cheaper" | "browse";

export type Anchor =
  | { type: "product"; id: number }
  | { type: "image"; hash: string }
  | { type: "url"; value: string };

export type ColorNorm = "black" | "white" | "beige" | "ecru" | (string & {});

/**
 * `lowest_price` / `best_match` (karar 0202): yalnız METİN aramada, sohbet sekmeleri için.
 * `closest_match` ÇAPA ürüne benzerliktir (metin aramasında yoktur); `best_match` ondan farklıdır.
 */
export type SortMode = "balanced" | "best_deal" | "closest_match" | "lowest_price" | "best_match";

/**
 * Kategori filtresinin kaynagi (karar 0190). `category_path` ile birlikte tasinir.
 * - `explicit_ui`: kullanici arayuzden/URL'den acikca secti -> kesin filtre, gevsetilmez.
 * - `explicit_text_verified`: kullanicinin metninden cikti ve sozluk/katalogla dogrulandi ->
 *   kesin filtre; dogrulama tutmazsa yumusak ipucuna (`category_hint`) duser.
 * Kaynagi bilinmeyen `category_path` (eski cagiran, eski onbellek) metin aramasinda bugunku
 * gibi kesin filtredir ama ACIK sayilmaz: anlamsal secicide `inferred` gibi davranir.
 * Tahmin edilen kategori `category_path`e YAZILMAZ; `category_hint`e yazilir.
 */
export type CategoryFilterSource = "explicit_ui" | "explicit_text_verified";

export interface QueryFilters {
  category_path?: string;
  category_source?: CategoryFilterSource;
  /**
   * Tahmin edilen kategori (model, IntentV2 R kipi, dogrulanamamis metin): yalniz siralama
   * sinyali. Hicbir urunu dislamaz; kategorisiz urun aday kalir (karar 0190).
   */
  category_hint?: string;
  color?: ColorNorm[];
  price_min?: number | null;
  price_max?: number | null;
  size_norm?: string;
  brand_include?: string[];
  brand_exclude?: string[];
  in_stock_only?: boolean;
  merchant_ids?: number[] | null;
}

/** Uygunluk dogrulayicisinin girdisi (karar 0370): kullanicinin OZGUN sorgusu. */
export interface SearchConstraints {
  text: string;
  unparsed?: string;
  text_slots?: string[][];
  filters: QueryFilters;
}

export interface QueryObject {
  intent: Intent;
  anchor: Anchor | null;
  text: string;
  filters: QueryFilters;
  style_tags: string[];
  sort: SortMode;
  unparsed: string;
  confidence: number;
  /**
   * Metin kapisinin slotlari (docs/decisions/0029): `unparsed`in katlanmis
   * tokenlari, `synonym` sozluk satirlariyla genisletilmis. Her slot bir
   * alternatif listesi; son slot bas isimdir. Eski onbellek satirlarinda
   * yoktur — o zaman `unparsed` tokenlarindan uretilir.
   */
  text_slots?: string[][];
  /**
   * Yumusak terimler (F-3, `SEARCH_SOFT_TERMS=on`): kullanim amaci/tercih kelimeleri ("gunluk",
   * "okul"); metin kapisina girmez, yalniz siralama/gosterim icin tasinir.
   */
  soft_terms?: string[];
  /** Karar 0305: baslikta gecerse urun ELENMEZ, siralamada alta iner (ikincil alt tur). */
  secondary_terms?: string[];
  /**
   * Zaman asimi geri dususu. `"priced"`: aday kumesi yalniz teklifi olan urunler (karar 0216).
   * `"bounded"`: ana urun dali sinirli sayida satiri inceler (karar 0305).
   */
  candidate_scope?: "priced" | "bounded";
  /**
   * Dogrulanmis IntentV2 rolu (karar 0197): yalniz siralama; onbellege yazilmaz, `applyIntentPlan` ekler.
   * `accessory`/`part` ise ana urun aksesuar kademesi uygulanmaz.
   */
  product_role?: "main" | "accessory" | "part";
  /**
   * Karar 0370: gevsetilmis arama adimlari ozgun sorguyu tasir; zorunlu kriterler (tur, renk, butce)
   * gevsetilen sorgudan degil bundan okunur. Onbellege yazilmaz.
   */
  origin?: SearchConstraints;
}
