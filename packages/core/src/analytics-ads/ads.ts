/**
 * Reklam etiketleri (karar 0337): Google Ads ve Meta Pixel. Saf fonksiyonlar; istemci
 * `@arilla/core/ad-tags` alt yolundan import eder. İki etiket de yalnızca pazarlama
 * rızasıyla yüklenir; adres satırındaki arama metni ya da sohbet kimliği gönderilmez.
 */
import { sanitizePage, UTM_PARAMS } from "../analytics-ga4/measurement.ts";

const GOOGLE_ADS_ID = /^AW-[0-9]{9,12}$/;
const GOOGLE_ADS_LABEL = /^[A-Za-z0-9_-]{5,40}$/;
const META_PIXEL_ID = /^[0-9]{14,18}$/;

export function parseGoogleAdsId(raw: string | undefined | null): string | null {
  const value = raw?.trim().toUpperCase() ?? "";
  return GOOGLE_ADS_ID.test(value) ? value : null;
}

export function parseGoogleAdsLabel(raw: string | undefined | null): string | null {
  const value = raw?.trim() ?? "";
  return GOOGLE_ADS_LABEL.test(value) ? value : null;
}

export function parseMetaPixelId(raw: string | undefined | null): string | null {
  const value = raw?.trim() ?? "";
  return META_PIXEL_ID.test(value) ? value : null;
}

export const GOOGLE_ADS_SCRIPT_ORIGINS = [
  "https://www.googletagmanager.com",
  "https://www.googleadservices.com",
  "https://googleads.g.doubleclick.net",
  "https://www.google.com",
] as const;
export const GOOGLE_ADS_CONNECT_ORIGINS = [
  "https://www.google.com",
  "https://www.googleadservices.com",
  "https://googleads.g.doubleclick.net",
  "https://*.g.doubleclick.net",
  "https://ad.doubleclick.net",
] as const;
export const GOOGLE_ADS_FRAME_ORIGINS = ["https://td.doubleclick.net"] as const;
export const META_SCRIPT_ORIGIN = "https://connect.facebook.net";
export const META_CONNECT_ORIGINS = ["https://www.facebook.com", META_SCRIPT_ORIGIN] as const;

/** Reklam tıklama kimlikleri: atıf için gerekli, kişisel metin taşımaz. */
const CLICK_ID_PARAMS = ["gclid", "gbraid", "wbraid", "fbclid"];
const SAFE_PARAMS = new Set<string>([...UTM_PARAMS, ...CLICK_ID_PARAMS]);

/**
 * Meta betiği adresi ve yönlendireni KENDİSİ okur; değiştirilemez. Bu yüzden betik
 * yalnızca ikisi de tamamen güvenliyse çalıştırılır: ölçülen bir yol, arındırmanın
 * değiştirmediği bir adres ve yalnızca `utm_*` / tıklama kimliği parametreleri.
 */
export function isSafeForPixel(href: string, origin: string): boolean {
  const page = sanitizePage(href, origin);
  if (page === null) return false;
  const url = new URL(href, origin);
  // Giriş ve kayıt alanlarında e-posta/telefon vardır: betik hiç çalışmaz.
  if (url.pathname === "/giris" || url.pathname.startsWith("/giris/")) return false;
  if (url.pathname !== page.path) return false;
  return [...url.searchParams.keys()].every((key) => SAFE_PARAMS.has(key));
}

/** Dış yönlendiren güvenlidir (tarayıcı politikası); iç yönlendiren aynı süzgeçten geçer. */
export function isSafeReferrer(referrer: string, origin: string): boolean {
  if (!referrer) return true;
  try {
    if (new URL(referrer).origin !== new URL(origin).origin) return true;
  } catch {
    return false;
  }
  return isSafeForPixel(referrer, origin);
}

/** Oturum kaydı yapılmayan sayfalar: arama ve sohbet (karar 0339). */
const REPLAY_BLOCKED = ["/ara", "/sohbet", "/paylas/sohbet"];

/**
 * Oturum kaydı (Microsoft Clarity) adresi ve sayfa içeriğini KENDİSİ okur; arındırılmış adres
 * verilemez. Arama ve sohbet sayfalarında, serbest metinli parametrede, yapıştırılan ürün
 * linki yolunda ve ölçülmeyen yollarda hiç çalışmaz.
 */
export function isSafeForReplay(href: string, origin: string): boolean {
  if (sanitizePage(href, origin) === null) return false;
  const url = new URL(href, origin);
  const path = url.pathname.toLowerCase();
  if (REPLAY_BLOCKED.some((base) => path === base || path.startsWith(`${base}/`))) return false;
  // Link araması: yolun kendisi kullanıcının yapıştırdığı adrestir.
  if (/[.:@]|%3a|%40|%2e/.test(path)) return false;
  return [...url.searchParams.keys()].every((key) => SAFE_PARAMS.has(key));
}

/** Mağaza çıkışı: aynı kökende `/git/...` bağlantısı (CLAUDE.md kural 8). */
export function isStoreExitLink(href: string, origin: string): boolean {
  try {
    const url = new URL(href, origin);
    return url.origin === new URL(origin).origin && url.pathname.startsWith("/git/");
  } catch {
    return false;
  }
}
