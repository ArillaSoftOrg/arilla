import type { TrendCategory, TrendType } from "@arilla/db";
import type { TrendTermClassification } from "./public-taxonomy.ts";
import type { TrendPhase, TrendScheduleNote } from "./schedule.ts";

/**
 * Bir trendin /trendler'de ve adresinde gorunmesi icin gereken en az urun.
 * Daha azi "bozuk izgara" olur; urun uydurup doldurmak yerine trend gizlenir
 * (detay adresi 404). Esik kod sabitidir, DB'ye gitmez.
 */
export const MIN_PUBLIC_TREND_PRODUCTS = 4;

/** Kart onizlemesinde AYNI ANDA gorunen kucuk urun gorseli sayisi. */
export const TREND_THUMBNAIL_COUNT = 4;

/**
 * Onizleme havuzu: kirik gorselin yerine sonraki urunu koyabilmek icin gorunenden
 * fazla aday tasinir (`TrendSummary.thumbnails`). Arayuz ilk `TREND_THUMBNAIL_COUNT`
 * saglam olani gosterir.
 */
export const TREND_THUMBNAIL_POOL = 8;

export type TrendHeroSource = "trend" | "product" | "placeholder";

export interface TrendThumbnail {
  productId: number;
  title: string;
  brandName: string | null;
  imageUrl: string;
}

/** `/trendler` kartinin tum verisi; tek okuma yolundan gelir. */
export interface TrendSummary {
  id: number;
  slug: string;
  title: string;
  description: string;
  category: TrendCategory;
  trendType: TrendType;
  featured: boolean;
  /** Mevsimlik/kampanya trendi ve `active_from <= now < active_until` (bos uc = sinirsiz). */
  activeNow: boolean;
  /** Takvim fazi (karar 0319); okuma katmani doldurur. */
  phase?: TrendPhase;
  /** Dogrudan URL indekslenebilir mi; `false` = noindex. Yalniz bayrak aciksa `false` olabilir. */
  indexable?: boolean;
  /** Dogrudan URL bilgilendirmesi (biten sezonluk/kampanya); yalniz bayrak aciksa dolu. */
  scheduleNote?: TrendScheduleNote | null;
  /** `scheduleNote = "upcoming"` iken baslangic gunu (Europe/Istanbul, `YYYY-MM-DD`); yoksa null. */
  scheduleStartDay?: string | null;
  /** Cozulmus kapak: trend gorseli -> temsilci urun gorseli -> null (yer tutucu). */
  heroImageUrl: string | null;
  heroSource: TrendHeroSource;
  /**
   * Ozel kapagin odak noktasi (0-1; karar 0318). Yalniz `heroSource = 'trend'` iken dolu olabilir;
   * yok/merkez = null. Duzen ve oran degismez, yalniz `object-position` etkilenir.
   */
  heroFocal?: { x: number; y: number } | null;
  /**
   * Yuklenmis ozel kapagin `srcset`i (480w/960w turevler + master; karar 0318). Yalniz `heroSource = 'trend'`
   * ve master anahtari bilinen kapaklarda dolu; eski/dis adresli kapaklarda null (tek `heroImageUrl`).
   */
  heroSrcSet?: string | null;
  /**
   * Sirali kapak adaylari (`heroImageUrl` ilki). Kirik gorselde arayuz siradakini
   * dener; bos = yer tutucu. Bkz. `heroCandidateUrls`.
   */
  heroCandidates: string[];
  /** Gosterilebilir (gorselli, fiyatli, stokta) urun sayisi. */
  productCount: number;
  /** Kurus; gosterilebilir urunlerin en dusuk `min_price`'i. */
  startingPrice: number | null;
  /** Onizleme havuzu (en cok `TREND_THUMBNAIL_POOL`), `sort_order` sirasinda. */
  thumbnails: TrendThumbnail[];
  /** Gorunur kategori/tema uyeligi (karar 0317). Yalniz `/trendler` liste yolu doldurur. */
  classification?: TrendTermClassification;
}

export interface TrendProductItem {
  productId: number;
  slug: string;
  title: string;
  brandName: string | null;
  primaryImageUrl: string | null;
  minPrice: number | null;
  offerCount: number;
  /** 0037: kart fiyati varyantlar arasi baslangic fiyati mi. */
  priceFromVariants: boolean;
}

export interface TrendDetail {
  trend: TrendSummary;
  products: TrendProductItem[];
}

/** Sitemap satiri: yalniz adres. `lastmod` yazilmaz (urun baglari degisince trend satiri guncellenmez). */
export interface SitemapTrend {
  slug: string;
}
