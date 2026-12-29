/**
 * Güvenlik başlıkları (docs/decisions/0050). `next.config.ts` `headers()`
 * bunları her yanıta koyar; `/yonetim` dahil tek merkez.
 *
 * İçerik politikası, sitenin bugün gerçekten yüklediğine göre yazılmıştır:
 * - Betik, stil, font yalnızca kendi kökenimizden (CLAUDE.md: üçüncü taraf
 *   CDN yok). Next App Router hidrasyon için satır içi betik basar; nonce
 *   her sayfayı dinamik yapacağından `'unsafe-inline'` bilerek kalır.
 *   `'unsafe-eval'` yalnızca `next dev` (hızlı yenileme) içindir.
 * - Ürün görselleri mağazaların kendi `https:` adreslerinden gelir; görsel
 *   aramada önizleme `blob:`.
 * - Çerçeveleme tamamen kapalı (`frame-ancestors 'none'` + eski tarayıcılar
 *   için `X-Frame-Options: DENY`): yönetim ekranı başka bir siteye gömülüp
 *   tıklatılamaz.
 * - `form-action`: Google ve Apple girişleri sağlayıcıya yönlendirir;
 *   tarayıcılar form gönderiminden sonraki yönlendirmeyi de denetler.
 * - HSTS yalnızca üretimde; alt alan adları ve preload listesi bilerek yok
 *   (HTTPS'siz bir alt alan adı kilitlenmesin).
 * - Tek istisna GA4 (karar 0087): yalnızca `GA4_MEASUREMENT_ID` geçerliyse
 *   `script-src`/`connect-src`'ye Google ölçüm kökenleri eklenir. Betik yine
 *   de rıza kapısından geçmeden yüklenmez. Yönetim alanı bu genişlemeyi
 *   almaz: `/yonetim` yanıtları GA4'süz CSP ile ezilir.
 */
import {
  GOOGLE_ADS_CONNECT_ORIGINS,
  GOOGLE_ADS_FRAME_ORIGINS,
  GOOGLE_ADS_SCRIPT_ORIGINS,
  META_CONNECT_ORIGINS,
  META_SCRIPT_ORIGIN,
  parseGoogleAdsId,
  parseMetaPixelId,
} from "@arilla/core/ad-tags";
import { isHttpsProductionDeploy } from "@arilla/core/deploy-env";
import {
  GA4_CONNECT_ORIGINS,
  GA4_SCRIPT_ORIGIN,
  parseMeasurementId,
} from "@arilla/core/ga4-measurement";
import {
  CLARITY_CONNECT_ORIGINS,
  CLARITY_SCRIPT_ORIGINS,
  GTM_CONNECT_ORIGINS,
  GTM_FRAME_ORIGIN,
  GTM_SCRIPT_ORIGIN,
  parseClarityId,
  parseGtmId,
} from "@arilla/core/gtm";
import { umamiTrackerFromEnv } from "@arilla/core/umami-tracker";
import {
  COLLECTION_PAGE_PATH,
  COLLECTION_PAGE_PATHS,
} from "./app/yonetim/katalog/toplama/document-load.ts";

export interface SecurityHeader {
  key: string;
  value: string;
}

export interface SecurityHeaderOptions {
  /** `next dev` ise true: `'unsafe-eval'` ve HMR websocket'i. */
  development: boolean;
  /** Üretim HTTPS dağıtımı ise true: HSTS ve `upgrade-insecure-requests`. */
  production: boolean;
  /** Geçerli GA4 ölçüm kimliği tanımlı mı (karar 0087). */
  ga4?: boolean;
  /** Geçerli GTM kapsayıcı kimliği tanımlı mı (karar 0219). */
  gtm?: boolean;
  /** Geçerli Clarity proje kimliği tanımlı mı (karar 0219). Betik yine rıza kapısındadır. */
  clarity?: boolean;
  /** Geçerli Google Ads / Meta Pixel kimliği tanımlı mı (karar 0337). */
  googleAds?: boolean;
  metaPixel?: boolean;
  /** Umami kökeni (karar 0116); yalnızca izleyici etkinken. Betik yine rıza kapısındadır. */
  umamiOrigin?: string | null;
  /** Ek `connect-src` kokenleri; yalnızca katalog toplama sayfası (karar 0117). */
  extraConnectOrigins?: string[];
}

export const OAUTH_FORM_TARGETS = ["https://accounts.google.com", "https://appleid.apple.com"];

export function contentSecurityPolicy(options: SecurityHeaderOptions): string {
  const directives: [string, string[]][] = [
    ["default-src", ["'self'"]],
    [
      "script-src",
      [
        "'self'",
        "'unsafe-inline'",
        ...(options.development ? ["'unsafe-eval'"] : []),
        ...(options.ga4 || options.gtm ? [GA4_SCRIPT_ORIGIN] : []),
        ...(options.gtm ? [GTM_SCRIPT_ORIGIN] : []),
        ...(options.clarity ? CLARITY_SCRIPT_ORIGINS : []),
        ...(options.googleAds ? GOOGLE_ADS_SCRIPT_ORIGINS : []),
        ...(options.metaPixel ? [META_SCRIPT_ORIGIN] : []),
        ...(options.umamiOrigin ? [options.umamiOrigin] : []),
      ],
    ],
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", "blob:", "https:"]],
    ["font-src", ["'self'"]],
    [
      "connect-src",
      [
        "'self'",
        ...(options.development ? ["ws:", "wss:"] : []),
        ...(options.ga4 ? GA4_CONNECT_ORIGINS : []),
        ...(options.gtm ? GTM_CONNECT_ORIGINS : []),
        ...(options.clarity ? CLARITY_CONNECT_ORIGINS : []),
        ...(options.googleAds ? GOOGLE_ADS_CONNECT_ORIGINS : []),
        ...(options.metaPixel ? META_CONNECT_ORIGINS : []),
        ...(options.umamiOrigin ? [options.umamiOrigin] : []),
        ...(options.extraConnectOrigins ?? []),
      ],
    ],
    [
      "frame-src",
      [
        "'self'",
        ...(options.gtm ? [GTM_FRAME_ORIGIN] : []),
        ...(options.googleAds ? GOOGLE_ADS_FRAME_ORIGINS : []),
      ],
    ],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'", ...OAUTH_FORM_TARGETS]],
    ["frame-ancestors", ["'none'"]],
  ];
  const parts = directives.map(([name, values]) => `${name} ${values.join(" ")}`);
  if (options.production) parts.push("upgrade-insecure-requests");
  return parts.join("; ");
}

export function securityHeaders(options: SecurityHeaderOptions): SecurityHeader[] {
  const headers: SecurityHeader[] = [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(options) },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
    },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
  if (options.production) {
    headers.push({ key: "Strict-Transport-Security", value: "max-age=31536000" });
  }
  return headers;
}

/**
 * Yönetim alanı ayrıca dizine eklenmez. (`Cache-Control` burada verilmez:
 * Next üretimde config'teki değeri ezer; yönetim sayfaları zaten dinamik.)
 */
export const ADMIN_EXTRA_HEADERS: SecurityHeader[] = [
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

/** Auth alt akışları, arama sonuçları ve kullanıcıya özel yüzeyler dizine girmez. */
export const PRIVATE_EXTRA_HEADERS: SecurityHeader[] = [
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

/**
 * Adresinde tek kullanımlık token taşıyan yollar (e-posta giriş bağlantısı,
 * abonelik iptali). Genel `Referrer-Policy`'yi `no-referrer` ile ezer: route
 * ve sayfa bunu zaten ister, config başlığı onu bastırmasın. Next'te aynı
 * anahtar için listede SONRAKİ eşleşme kazanır.
 */
export const TOKEN_URL_PATHS = [
  "/giris/dogrula",
  "/giris/eposta-dogrula",
  "/giris/sifre-sifirla",
  "/abonelik-iptali",
  "/api/email/unsubscribe",
];

/** Yönetim: dizin dışı + GA4 kökenleri OLMAYAN CSP (yalnızca GA4 açıkken ezmek gerekir). */
function adminHeaders(options: SecurityHeaderOptions): SecurityHeader[] {
  const thirdParty =
    options.ga4 || options.gtm || options.clarity || options.googleAds || options.metaPixel;
  if (!thirdParty && !options.umamiOrigin) {
    return ADMIN_EXTRA_HEADERS;
  }
  return [
    ...ADMIN_EXTRA_HEADERS,
    {
      key: "Content-Security-Policy",
      value: contentSecurityPolicy({
        ...options,
        ga4: false,
        gtm: false,
        clarity: false,
        googleAds: false,
        metaPixel: false,
        umamiOrigin: null,
      }),
    },
  ];
}

/**
 * Katalog toplama sayfası (karar 0117): yönetici tarayıcısı kaynak mağazadan okur.
 * İzin YALNIZCA bu yolda ve yalnızca `connect-src` için bir kökene verilir; GA4 yok.
 */
export const COLLECTION_CONNECT_ORIGINS = ["https://www.hepsiburada.com"];
// Yol tek kaynaktan: toplayici ayni sabitle belgenin bu yolda yuklendigini dogrular.
export { COLLECTION_PAGE_PATH, COLLECTION_PAGE_PATHS };

function collectionHeaders(options: SecurityHeaderOptions): SecurityHeader[] {
  return [
    ...ADMIN_EXTRA_HEADERS,
    {
      key: "Content-Security-Policy",
      value: contentSecurityPolicy({
        ...options,
        ga4: false,
        gtm: false,
        clarity: false,
        googleAds: false,
        metaPixel: false,
        extraConnectOrigins: COLLECTION_CONNECT_ORIGINS,
      }),
    },
  ];
}

/** `next.config.ts` `headers()` girdisi. Sıra önemli: özel girdiler sonra. */
export function securityHeaderRoutes(options: SecurityHeaderOptions) {
  return [
    { source: "/:path*", headers: securityHeaders(options) },
    { source: "/yonetim", headers: adminHeaders(options) },
    { source: "/yonetim/:path*", headers: adminHeaders(options) },
    // Karar 0230: tek toplama merkezinin iki yolu (kok + Trendyol eklentisinin eslestigi yol).
    ...COLLECTION_PAGE_PATHS.map((source) => ({ source, headers: collectionHeaders(options) })),
    { source: "/giris/:path*", headers: PRIVATE_EXTRA_HEADERS },
    // Karar 0204: ana sayfada acilan ozel konusma (`/?s=`) ve arama turu (`/?q=`) dizinlenmez.
    { source: "/", has: [{ type: "query" as const, key: "s" }], headers: PRIVATE_EXTRA_HEADERS },
    { source: "/", has: [{ type: "query" as const, key: "q" }], headers: PRIVATE_EXTRA_HEADERS },
    { source: "/sohbet", headers: PRIVATE_EXTRA_HEADERS },
    { source: "/sohbet/:path*", headers: PRIVATE_EXTRA_HEADERS },
    { source: "/hesap", headers: PRIVATE_EXTRA_HEADERS },
    { source: "/hesap/:path*", headers: PRIVATE_EXTRA_HEADERS },
    { source: "/gecmis", headers: PRIVATE_EXTRA_HEADERS },
    { source: "/kaydettiklerim", headers: PRIVATE_EXTRA_HEADERS },
    { source: "/alarmlar", headers: PRIVATE_EXTRA_HEADERS },
    ...TOKEN_URL_PATHS.map((source) => ({
      source,
      headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
    })),
  ];
}

/** Çalışma ortamından seçenekler. */
export function securityHeaderOptionsFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): SecurityHeaderOptions {
  const production = env.NODE_ENV === "production";
  return {
    development: !production,
    // HTTPS uretim: `DEPLOY_ENV=production` (karar 0109). Yerelde http uzerinden
    // `next start` HSTS almaz.
    production: isHttpsProductionDeploy(env),
    ga4: parseMeasurementId(env.GA4_MEASUREMENT_ID) !== null,
    gtm: parseGtmId(env.GTM_CONTAINER_ID) !== null,
    clarity: parseClarityId(env.CLARITY_PROJECT_ID) !== null,
    googleAds: parseGoogleAdsId(env.GOOGLE_ADS_ID) !== null,
    metaPixel: parseMetaPixelId(env.META_PIXEL_ID) !== null,
    umamiOrigin: umamiTrackerFromEnv(env)?.baseUrl ?? null,
  };
}
