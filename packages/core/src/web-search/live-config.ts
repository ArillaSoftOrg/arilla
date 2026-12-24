/**
 * Harici (SerpApi) canlı alışveriş araması yapılandırması (docs/decisions/0322, Faz B).
 *
 * Bayrak varsayılan KAPALI. Üretimde ek olarak hukuki onay bayrağı gerekir (`WEB_SEARCH_LEGAL_APPROVED`
 * ile aynı kural); hukuki onay verilmeden üretimde açılmaz. Bu dosya hiçbir yan etki üretmez ve hiçbir yerden
 * çağrılmaz (sohbete/arama sayfasına bağlanmadı; Faz C).
 *
 * Kredi sınırları ücretsiz plana göre kuruludur (250 kredi/ay, 50 arama/saat). Ortam değişkenleri sınırları
 * yalnız DÜŞÜREBİLİR: tavanı yükseltmek kod değişikliği ve yeni bir karar ister (otomatik ücretli plana
 * geçiş ve sessiz sınır artışı olmaz).
 */
import { isProductionEnv } from "./config.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** İki ayrı kredi türü: arama (liste) ve ürün detayı (tıklama anında mağaza bağlantısı çözümleme). */
export const LIVE_OPERATIONS = ["search", "resolve"] as const;
export type LiveOperation = (typeof LIVE_OPERATIONS)[number];

/** `api_usage.operation` (`admin/coverage.ts` `AI_OPERATIONS`'ta sınıflı). Arama ve ürün detayı ayrı ölçülür. */
export const LIVE_SEARCH_OPERATION = "live_shopping_search";
export const LIVE_RESOLVE_OPERATION = "live_shopping_resolve";
export const LIVE_USAGE_OPERATION: Readonly<Record<LiveOperation, string>> = {
  search: LIVE_SEARCH_OPERATION,
  resolve: LIVE_RESOLVE_OPERATION,
};
export const LIVE_USAGE_MODEL_VERSION = "serpapi:google_shopping";
/**
 * Ücretsiz planda artımlı maliyet yoktur; tutar uydurulmaz ("fiyatlanmamış" = 0, karar 0102 ile aynı ilke).
 * Ücretli plan seçilirse fiyat kuralı ayrıca eklenmelidir.
 */
export const LIVE_COST_MICROS = 0;

export const LIVE_FLIGHT_TTL_MS = 20_000;
/** Plan/kalan kota görünümü bu kadar saniye önbelleklenir (ücretsiz hesap ucu). */
export const LIVE_PLAN_CHECK_TTL_MS = 60_000;
export const LIVE_PLAN_ERROR_TTL_MS = 15_000;

export interface LiveLimits {
  /** Sistem geneli, Europe/Istanbul ayı: arama + detay toplam kredi. */
  monthly: number;
  /** Sistem geneli, Europe/Istanbul günü: toplam kredi. */
  daily: number;
  /** Sistem geneli, Europe/Istanbul saati: toplam kredi. */
  hourly: number;
  /** Kullanıcı (ya da IP özeti) başına, işlem türüne göre. */
  userHour: Readonly<Record<LiveOperation, number>>;
  userDay: Readonly<Record<LiveOperation, number>>;
}

/** Bu değerlerin üstüne ortam değişkeniyle ÇIKILAMAZ. */
export const LIVE_LIMIT_CEILING: LiveLimits = {
  monthly: 200,
  daily: 40,
  hourly: 40,
  userHour: { search: 5, resolve: 10 },
  userDay: { search: 15, resolve: 30 },
};

export const LIVE_LIMIT_DEFAULTS: LiveLimits = {
  monthly: 200,
  daily: 20,
  hourly: 40,
  userHour: { search: 3, resolve: 6 },
  userDay: { search: 8, resolve: 16 },
};

function pick(raw: string | undefined, fallback: number, ceiling: number): number {
  const text = raw?.trim();
  if (text === undefined || !/^\d{1,6}$/.test(text)) return fallback;
  return Math.min(Number(text), ceiling);
}

/** Ortam değişkenlerinden sınırlar; geçersiz/boş değer varsayılan, tavanın üstü tavana indirilir. */
export function liveLimits(env: Env = process.env): LiveLimits {
  const d = LIVE_LIMIT_DEFAULTS;
  const c = LIVE_LIMIT_CEILING;
  return {
    monthly: pick(env.LIVE_SHOPPING_MONTHLY_CAP, d.monthly, c.monthly),
    daily: pick(env.LIVE_SHOPPING_DAILY_CAP, d.daily, c.daily),
    hourly: pick(env.LIVE_SHOPPING_HOURLY_CAP, d.hourly, c.hourly),
    userHour: {
      search: pick(env.LIVE_SHOPPING_USER_SEARCH_HOUR, d.userHour.search, c.userHour.search),
      resolve: pick(env.LIVE_SHOPPING_USER_RESOLVE_HOUR, d.userHour.resolve, c.userHour.resolve),
    },
    userDay: {
      search: pick(env.LIVE_SHOPPING_USER_SEARCH_DAY, d.userDay.search, c.userDay.search),
      resolve: pick(env.LIVE_SHOPPING_USER_RESOLVE_DAY, d.userDay.resolve, c.userDay.resolve),
    },
  };
}

const API_KEY_SHAPE = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * `LIVE_SHOPPING_ENABLED=true` + geçerli biçimli `SERPAPI_API_KEY`; üretimde ayrıca
 * `LIVE_SHOPPING_LEGAL_APPROVED=true` (hukuki onay verildikten sonra elle açılır).
 * Bu kural `isWebSearchEnabled` ile aynıdır ve gevşetilmemiştir.
 */
export function isLiveShoppingEnabled(env: Env = process.env): boolean {
  if (env.LIVE_SHOPPING_ENABLED?.trim().toLowerCase() !== "true") return false;
  if (!API_KEY_SHAPE.test(env.SERPAPI_API_KEY?.trim() ?? "")) return false;
  if (isProductionEnv(env) && env.LIVE_SHOPPING_LEGAL_APPROVED?.trim().toLowerCase() !== "true") {
    return false;
  }
  return true;
}
