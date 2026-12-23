/**
 * Eklentiyle toplanan sitelerin adaptor kaydi (karar 0239). Tarayiciya paketlenir: sunucu ya da
 * veritabani bagimliligi YOK. Yeni site = yeni cikarici + burada tek girdi; aktarim (relay),
 * sablon, zamanlayici ve eklenti siteyi buradan bulur.
 */

import {
  canonicalGratisProductUrl,
  canonicalRossmannProductUrl,
  extractGratisPage,
  extractRossmannPage,
  GRATIS_ORIGIN,
  isGratisListingPath,
  isRossmannListingPath,
  ROSSMANN_ORIGIN,
  type ShopInputs,
} from "./extract-loyalty-shop.ts";
import {
  canonicalN11ProductUrl,
  extractN11Page,
  isN11ListingPath,
  N11_ORIGIN,
} from "./extract-n11.ts";
import {
  canonicalPazaramaProductUrl,
  type DomRoot,
  extractPazaramaPage,
  isPazaramaListingPath,
  PAZARAMA_ORIGIN,
} from "./extract-pazarama.ts";
import {
  canonicalPttavmProductUrl,
  extractPttavmPage,
  isPttavmListingPath,
  PTTAVM_ORIGIN,
} from "./extract-pttavm.ts";
import {
  canonicalTrendyolProductUrl,
  collectTrendyolPageInputs,
  extractTrendyolPage,
  isTrendyolListingPath,
  TRENDYOL_ORIGIN,
  type TrendyolExtractedPage,
} from "./extract-trendyol.ts";

export interface SiteAdapter {
  /** `sources.ts` kaynak kimligi. */
  id: string;
  label: string;
  /** `https://www.ornek.com` (sonda egik cizgi yok). */
  origin: string;
  /** Kanonik urun adresi; urun adresi degilse null. */
  canonicalProductUrl(raw: string): string | null;
  /** Liste sayfasi yolu; liste degilse null. */
  listingPath(raw: string): string | null;
  /** Liste sayfalama sorgu parametresi (2..N); sayfalama okunamiyorsa null. */
  pageParam: string | null;
  /** Adresi yeniden kurulamayan arama yollari (sorgu saklanmaz). */
  searchPaths: readonly string[];
  /** Acik sayfada zaten bulunan veriyi okur; ag istegi atmaz. */
  extractPage(
    doc: Parameters<typeof collectTrendyolPageInputs>[0],
    url: string,
    observedAt: string,
    /** Karar 0286: yalniz Trendyol; DOM'daki satici aciklamasi HTML'i. Digerleri yok sayar. */
    extras?: { descriptionHtml?: string | null },
  ): TrendyolExtractedPage;
}

export const trendyolAdapter: SiteAdapter = {
  id: "trendyol",
  label: "Trendyol",
  origin: TRENDYOL_ORIGIN,
  canonicalProductUrl: canonicalTrendyolProductUrl,
  listingPath: isTrendyolListingPath,
  pageParam: "pi",
  searchPaths: ["/sr"],
  extractPage: (doc, url, observedAt, extras) =>
    extractTrendyolPage({
      ...collectTrendyolPageInputs(doc, url, observedAt),
      descriptionHtml: extras?.descriptionHtml ?? null,
    }),
};

export const n11Adapter: SiteAdapter = {
  id: "n11",
  label: "n11",
  origin: N11_ORIGIN,
  canonicalProductUrl: canonicalN11ProductUrl,
  listingPath: isN11ListingPath,
  pageParam: "pg",
  searchPaths: ["/arama"],
  extractPage: (doc, url, observedAt) =>
    // Karar 0240 eki: sepet etiketi yalniz gorunen ogelerde; `doc` genel secicileri karsilamali.
    extractN11Page({
      ...collectTrendyolPageInputs(doc, url, observedAt),
      dom: doc as unknown as DomRoot,
    }),
};

export const pttavmAdapter: SiteAdapter = {
  id: "pttavm",
  label: "PttAVM",
  origin: PTTAVM_ORIGIN,
  canonicalProductUrl: canonicalPttavmProductUrl,
  listingPath: isPttavmListingPath,
  // Gomulu veri `?page=N` adresinde de 1. sayfayi tasiyor (karar 0241): sayfalama yok.
  pageParam: null,
  searchPaths: ["/arama"],
  extractPage: (doc, url, observedAt) =>
    extractPttavmPage(collectTrendyolPageInputs(doc, url, observedAt)),
};

export const pazaramaAdapter: SiteAdapter = {
  id: "pazarama",
  label: "Pazarama",
  origin: PAZARAMA_ORIGIN,
  canonicalProductUrl: canonicalPazaramaProductUrl,
  listingPath: isPazaramaListingPath,
  pageParam: "sayfa",
  searchPaths: ["/arama"],
  extractPage: (doc, url, observedAt) => {
    const { jsonLdTexts } = collectTrendyolPageInputs(doc, url, observedAt);
    // Karar 0242: gorunen ogeler de okunur; `doc` genel secicileri de karsilamalidir.
    return extractPazaramaPage({ url, observedAt, jsonLdTexts, dom: doc as unknown as DomRoot });
  },
};

/** Karar 0249: JSON-LD + gorunen ogeler. */
const shopInputs = (doc: unknown, url: string, observedAt: string): ShopInputs => ({
  url,
  observedAt,
  jsonLdTexts: collectTrendyolPageInputs(
    doc as Parameters<typeof collectTrendyolPageInputs>[0],
    url,
    observedAt,
  ).jsonLdTexts,
  dom: doc as ShopInputs["dom"],
});

export const gratisAdapter: SiteAdapter = {
  id: "gratis",
  label: "Gratis",
  origin: GRATIS_ORIGIN,
  canonicalProductUrl: canonicalGratisProductUrl,
  listingPath: isGratisListingPath,
  pageParam: null,
  searchPaths: [],
  extractPage: (doc, url, observedAt) => extractGratisPage(shopInputs(doc, url, observedAt)),
};

export const rossmannAdapter: SiteAdapter = {
  id: "rossmann",
  label: "Rossmann",
  origin: ROSSMANN_ORIGIN,
  canonicalProductUrl: canonicalRossmannProductUrl,
  listingPath: isRossmannListingPath,
  pageParam: null,
  searchPaths: [],
  extractPage: (doc, url, observedAt) => extractRossmannPage(shopInputs(doc, url, observedAt)),
};

export const SITE_ADAPTERS: readonly SiteAdapter[] = [
  trendyolAdapter,
  n11Adapter,
  pttavmAdapter,
  pazaramaAdapter,
  gratisAdapter,
  rossmannAdapter,
];

export function siteAdapter(id: string): SiteAdapter | null {
  return SITE_ADAPTERS.find((a) => a.id === id) ?? null;
}

/** Adresin kokenine gore adaptor; taninmayan site icin null. */
export function adapterForUrl(href: string): SiteAdapter | null {
  try {
    const { origin } = new URL(href);
    return SITE_ADAPTERS.find((a) => a.origin === origin) ?? null;
  } catch {
    return null;
  }
}

/** Icerik betigi yalnizca bu sayfalarda okur (urun / liste). */
export function isCollectibleUrl(href: string): boolean {
  const adapter = adapterForUrl(href);
  if (!adapter) return false;
  return adapter.canonicalProductUrl(href) != null || adapter.listingPath(href) != null;
}
