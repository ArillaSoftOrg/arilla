/**
 * Toplama kaynak kaydi (karar 0230): her kaynak TEK girdidir. Yonetim sayfasi sekmeleri,
 * zamanlayici, sablon turu, kayit dogrulamasi ve fiyat tazeligi buradan okunur. Yeni kaynak
 * (or. Pazarama, N11) = yeni girdi + yurutucu/baglayici; yeni sayfa degil.
 *
 * Kota, aralik, butce ve izin VERITABANINDADIR (`collection_source`, tetikleyici); burada yalniz
 * kaynagin nasil okundugu ve kayit bicimi durur.
 */

import { canonicalGratisProductUrl, canonicalRossmannProductUrl } from "./extract-loyalty-shop.ts";
import { canonicalN11ProductUrl } from "./extract-n11.ts";
import { canonicalPazaramaProductUrl } from "./extract-pazarama.ts";
import { canonicalPttavmProductUrl } from "./extract-pttavm.ts";
import type { ValidationRules } from "./validate.ts";

/**
 * - `browser_fetch`: yonetici tarayicisindaki sayfa kaynaga dogrudan istek atar (HB, 0117).
 * - `browser_extension`: yoneticinin actigi sayfayi eklenti okur (Trendyol, 0118).
 * - `server_api` / `server_feed`: resmi API ya da urun dosyasi; `services/ingest` baglayicisi ve
 *   sunucu zamanlayicisi calistirir, tarayici zamanlayicisina GIRMEZ (henuz tanimli kaynak yok).
 */
export type CollectionMethod = "browser_fetch" | "browser_extension" | "server_api" | "server_feed";

export type CollectionUnitKind = "query" | "product_page" | "listing_page";

/** Sablon icerigi: HB arama sorgulari (0230) ya da Trendyol adresleri (0229). */
export type TemplateKind = "queries" | "urls";

export interface CollectionSourceDef {
  id: string;
  /** Arayuz adi. */
  label: string;
  method: CollectionMethod;
  /** Doluysa kaynak ayrica bu ortam bayragi `true` iken acilir (varsayilan KAPALI). */
  envFlag?: string;
  rules: Omit<ValidationRules, "now" | "runStart">;
  unitKinds: readonly CollectionUnitKind[];
  templateKind: TemplateKind;
  /** Teklif fiyatinin tazelik siniri (gun); `services/ingest` kayit defterindeki `max_price_age` ile ayni. */
  maxPriceAgeDays: number;
}

/** Trendyol kanonik urun adresi: `https://www.trendyol.com/<marka>/<slug>-p-<contentId>`. */
function trendyolCanonical(url: string, externalId: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.hostname === "www.trendyol.com" &&
      /^\/[^/]+\/[^/]+-p-[0-9]{1,20}$/.test(u.pathname) &&
      u.pathname.endsWith(`-p-${externalId}`)
    );
  } catch {
    return false;
  }
}

/** n11 kanonik urun adresi: `https://www.n11.com/urun/<slug>-<id>`. */
function n11Canonical(url: string, externalId: string): boolean {
  return canonicalN11ProductUrl(url) === url && url.endsWith(`-${externalId}`);
}

/** PttAVM kanonik urun adresi: `https://www.pttavm.com/<slug>-p-<id>`. */
function pttavmCanonical(url: string, externalId: string): boolean {
  return canonicalPttavmProductUrl(url) === url && url.endsWith(`-p-${externalId}`);
}

/** Pazarama kanonik urun adresi: `https://www.pazarama.com/<slug>-p-<kod>`. */
function pazaramaCanonical(url: string, externalId: string): boolean {
  return canonicalPazaramaProductUrl(url) === url && url.endsWith(`-p-${externalId}`);
}

/** Sira = sekme sirasi. */
export const COLLECTION_SOURCES: readonly CollectionSourceDef[] = [
  {
    id: "hepsiburada",
    label: "Hepsiburada",
    method: "browser_fetch",
    rules: { urlHost: "hepsiburada.com", imageHost: "hepsiburada.net" },
    unitKinds: ["query"],
    templateKind: "queries",
    maxPriceAgeDays: 8,
  },
  {
    // Karar 0118: yonetici tarayicisinda acilan sayfa (eklenti), ek ag istegi yok.
    id: "trendyol",
    label: "Trendyol",
    method: "browser_extension",
    envFlag: "TRENDYOL_COLLECTION_ENABLED",
    rules: {
      urlHost: "trendyol.com",
      imageHost: "dsmcdn.com",
      externalIdPattern: /^[0-9]{1,20}$/,
      canonicalUrl: trendyolCanonical,
      extended: true,
    },
    unitKinds: ["product_page", "listing_page"],
    templateKind: "urls",
    maxPriceAgeDays: 8,
  },
  {
    // Karar 0240: eklentiyle okunan `window.model`, ek ag istegi yok.
    id: "n11",
    label: "n11",
    method: "browser_extension",
    envFlag: "N11_COLLECTION_ENABLED",
    rules: {
      urlHost: "n11.com",
      imageHost: "n11scdn.akamaized.net",
      externalIdPattern: /^[0-9]{1,20}$/,
      canonicalUrl: n11Canonical,
      extended: true,
    },
    unitKinds: ["product_page", "listing_page"],
    templateKind: "urls",
    maxPriceAgeDays: 8,
  },
  {
    // Karar 0241: eklentiyle okunan gomulu veri, ek ag istegi yok.
    id: "pttavm",
    label: "PttAVM",
    method: "browser_extension",
    envFlag: "PTTAVM_COLLECTION_ENABLED",
    rules: {
      urlHost: "pttavm.com",
      imageHost: "cdn-s3.pttavm.com",
      externalIdPattern: /^[0-9]{1,20}$/,
      canonicalUrl: pttavmCanonical,
      extended: true,
    },
    unitKinds: ["product_page", "listing_page"],
    templateKind: "urls",
    maxPriceAgeDays: 8,
  },
  {
    // Karar 0242: eklentiyle okunan gorunen ogeler ve JSON-LD, ek ag istegi yok.
    id: "pazarama",
    label: "Pazarama",
    method: "browser_extension",
    envFlag: "PAZARAMA_COLLECTION_ENABLED",
    rules: {
      urlHost: "pazarama.com",
      imageHost: "img.pzrmcdn.com",
      externalIdPattern: /^[A-Za-z0-9_-]{2,100}$/,
      canonicalUrl: pazaramaCanonical,
      extended: true,
    },
    unitKinds: ["product_page", "listing_page"],
    templateKind: "urls",
    maxPriceAgeDays: 8,
  },
  {
    // Karar 0249: eklentiyle okunan gorunen ogeler ve JSON-LD, ek ag istegi yok.
    id: "gratis",
    label: "Gratis",
    method: "browser_extension",
    envFlag: "GRATIS_COLLECTION_ENABLED",
    rules: {
      urlHost: "gratis.com",
      imageHost: "api.gratis.retter.io",
      externalIdPattern: /^[0-9]{1,20}$/,
      canonicalUrl: (url, id) => canonicalGratisProductUrl(url) === url && url.endsWith(`-p-${id}`),
      extended: true,
    },
    unitKinds: ["product_page", "listing_page"],
    templateKind: "urls",
    maxPriceAgeDays: 8,
  },
  {
    // Karar 0249: eklentiyle okunan gorunen ogeler ve JSON-LD, ek ag istegi yok.
    id: "rossmann",
    label: "Rossmann",
    method: "browser_extension",
    envFlag: "ROSSMANN_COLLECTION_ENABLED",
    rules: {
      urlHost: "rossmann.com.tr",
      imageHost: "cdn.rossmann.com.tr",
      externalIdPattern: /^[a-z0-9]{4,30}$/,
      canonicalUrl: (url, id) =>
        canonicalRossmannProductUrl(url) === url && url.endsWith(`-p-${id}`),
      extended: true,
    },
    unitKinds: ["product_page", "listing_page"],
    templateKind: "urls",
    maxPriceAgeDays: 8,
  },
];

export function collectionSourceDef(source: string): CollectionSourceDef | null {
  return COLLECTION_SOURCES.find((s) => s.id === source) ?? null;
}

/**
 * Kaynagin ortam bayragi acik mi. Bilinmeyen kaynak ve bayraksiz kaynak icin `true` (eski
 * davranis: yalniz Trendyol bayrak ister); veritabanindaki `collection_source.enabled` ayrica gerekir.
 */
export function isSourceFlagEnabled(
  source: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  const def = collectionSourceDef(source);
  if (!def?.envFlag) return true;
  return env[def.envFlag]?.trim().toLowerCase() === "true";
}

/** Kayitli ve bayragi acik kaynaklar (sira korunur). */
export function enabledCollectionSources(
  env: Readonly<Record<string, string | undefined>> = process.env,
): CollectionSourceDef[] {
  return COLLECTION_SOURCES.filter((s) => isSourceFlagEnabled(s.id, env));
}

/** Yonetici tarayicisi zamanlayicisinin yurutebildigi yontemler. */
export function isBrowserMethod(method: CollectionMethod): boolean {
  return method === "browser_fetch" || method === "browser_extension";
}
