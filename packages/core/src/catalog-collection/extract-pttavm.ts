/**
 * PttAVM cikaricisi (karar 0241). Sayfanin satir ici `window.__staticRouterHydrationData`
 * verisini okur; ag istegi atmaz. Yalniz adi gecen alanlar alinir (veri oturum belirteci de tasir).
 *
 * Fiyat kurali: indirimli fiyat sayfada "Sepete Ozel" olarak gosterilir; satis fiyati
 * `regularPrice`, indirimli deger sepet fiyatidir (JSON-LD fiyati sepet fiyatidir, kullanilmaz).
 */
import type {
  DropReason,
  TrendyolExtractedPage as ExtractedPage,
  TrendyolIntakeItem as IntakeItem,
  TrendyolPageInputs as PageInputs,
} from "./extract-trendyol.ts";
import { decimalToKurus, isRecord } from "./parse-helpers.ts";

export const PTTAVM_ORIGIN = "https://www.pttavm.com";
const IMAGE_HOST = "cdn-s3.pttavm.com";
const MAX_IMAGES = 6;
const MAX_ATTRIBUTES = 40;
const PRODUCT_PATH = /^\/[a-z0-9-]+-p-([0-9]{1,20})$/;
/** Kategori / marka-kategori listesi; `/kesfet/...` vitrin sayfasidir, liste degil. */
const LISTING_PATH = /^\/(?!kesfet\/)(?:[a-z0-9-]+\/)?[a-z0-9-]+-c-[0-9]{1,10}$/;

type Json = Record<string, unknown>;

const obj = (v: unknown): Json | null => (isRecord(v) ? v : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
const digits = (v: unknown): string | null =>
  (typeof v === "number" || typeof v === "string") && /^[0-9]{1,20}$/.test(String(v))
    ? String(v)
    : null;

export function canonicalPttavmProductUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const u = new URL(raw, PTTAVM_ORIGIN);
    if (u.origin !== PTTAVM_ORIGIN || !PRODUCT_PATH.test(u.pathname)) return null;
    return `${PTTAVM_ORIGIN}${u.pathname}`;
  } catch {
    return null;
  }
}

const idOf = (url: string | null) => url?.match(/-p-([0-9]{1,20})$/)?.[1] ?? null;

export function isPttavmListingPath(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.origin !== PTTAVM_ORIGIN) return null;
    return u.pathname === "/arama" || LISTING_PATH.test(u.pathname)
      ? u.pathname.slice(0, 200)
      : null;
  } catch {
    return null;
  }
}

/** `window.__staticRouterHydrationData = JSON.parse("...");` -> sorgu kayitlari. */
function queriesOf(scriptTexts: readonly string[]): Json[] | null {
  for (const script of scriptTexts) {
    const m = /window\.__staticRouterHydrationData\s*=\s*JSON\.parse\(/.exec(script);
    if (!m) continue;
    try {
      const literal = script.slice(m.index + m[0].length, script.lastIndexOf(")"));
      const data = obj(JSON.parse(JSON.parse(literal) as string));
      return Object.values(obj(data?.loaderData) ?? {}).flatMap((route) =>
        list(obj(obj(route)?.dehydratedState)?.queries).filter(isRecord),
      );
    } catch {
      return null;
    }
  }
  return null;
}

function queryData(queries: readonly Json[], names: readonly string[]): Json | null {
  const q = queries.find((entry) => names.includes(String(list(entry.queryKey)[0])));
  return obj(obj(q?.state)?.data);
}

function money(v: unknown): number | null {
  return typeof v === "number" && v > 0 ? decimalToKurus(v) : null;
}

function pricing(raw: unknown): { priceMinor: number; basketPriceMinor: number | null } | null {
  const p = obj(raw);
  if (!p || (p.currency !== "TL" && p.currency !== "TRY")) return null;
  const regular = money(p.regularPrice);
  if (regular == null) return null;
  const discounted = money(p.discountedPrice);
  return {
    priceMinor: regular,
    basketPriceMinor: discounted != null && discounted < regular ? discounted : null,
  };
}

function imagesOf(values: readonly unknown[]): string[] {
  const out: string[] = [];
  for (const raw of values) {
    if (typeof raw !== "string") continue;
    try {
      const u = new URL(raw);
      if (u.protocol === "https:" && u.hostname === IMAGE_HOST && !out.includes(u.toString())) {
        out.push(u.toString());
      }
    } catch {}
    if (out.length >= MAX_IMAGES) break;
  }
  return out;
}

function bump(d: Partial<Record<DropReason, number>>, r: DropReason) {
  d[r] = (d[r] ?? 0) + 1;
}

function productPage(input: PageInputs, data: Json): ExtractedPage {
  const dropped: Partial<Record<DropReason, number>> = {};
  const url = canonicalPttavmProductUrl(input.url);
  const id = idOf(url);
  const done = (items: IntakeItem[]): ExtractedPage => ({
    kind: "product_page",
    unitKey: id,
    items,
    rawCount: 1,
    structureFound: true,
    dropped,
  });
  const info = obj(data.info);
  if (!url || !id || !info) {
    bump(dropped, "no_content_id");
    return done([]);
  }
  if (digits(info.id) !== id) {
    bump(dropped, "stale_embedded_data");
    return done([]);
  }
  const title = text(info.name, 500);
  if (!title) {
    bump(dropped, "no_title");
    return done([]);
  }
  const price = pricing(obj(data.cart)?.price);
  if (!price || info.isPurchasable === false) {
    bump(dropped, "price_unverified");
    return done([]);
  }
  const jsonLd = list(obj(data.seo)?.jsonLd)
    .map(obj)
    .find((j) => j?.["@type"] === "Product");
  const images = imagesOf(list(jsonLd?.image));
  const attributes: Record<string, string> = {};
  for (const entry of list(jsonLd?.additionalProperty)) {
    const key = text(obj(entry)?.name, 80);
    const value = text(obj(entry)?.value, 200);
    if (key && value && Object.keys(attributes).length < MAX_ATTRIBUTES) attributes[key] ??= value;
  }
  const merchant = obj(info.merchant);
  const category = list(obj(info.category)?.breadcrumb)
    .map((c) => text(c, 100))
    .filter(Boolean);
  return done([
    {
      externalId: id,
      title,
      url,
      ...price,
      listPriceMinor: null,
      currency: "TRY",
      imageUrl: images[0] ?? null,
      imageUrls: images,
      brand: text(info.brand, 200),
      // PttAVM'nin `barcode` alani satici/uretici kodu olabiliyor; GTIN uydurulmaz.
      gtin: null,
      categoryRaw: category.join(" > ").slice(0, 500) || null,
      attributes: Object.keys(attributes).length > 0 ? attributes : null,
      sellerExternalId: digits(merchant?.id),
      sellerName: text(merchant?.name ?? merchant?.shop_name, 300),
      groupExternalId: null,
      variantExternalId: text(info.variantSku, 100),
      variantLabel: null,
      sourcePage: "product_page",
      sourceObservedAt: input.observedAt,
    },
  ]);
}

function listingPage(input: PageInputs, data: Json): ExtractedPage {
  const dropped: Partial<Record<DropReason, number>> = {};
  const products = list(data.products);
  const items: IntakeItem[] = [];
  const seen = new Set<string>();
  let unitKey: string | null = null;
  let requestedPage = 1;
  try {
    const u = new URL(input.url);
    unitKey = u.pathname.slice(0, 200) || null;
    requestedPage = Number(u.searchParams.get("page") ?? 1);
  } catch {}
  // Gomulu veri baska sayfaya aitse (or. `?page=2` adresinde 1. sayfa) kayit alinmaz.
  const stale = Number.isInteger(requestedPage) && requestedPage > 1 && data.page !== requestedPage;
  if (stale) bump(dropped, "stale_embedded_data");
  for (const raw of stale ? [] : products) {
    const c = obj(raw);
    const id = digits(c?.id);
    const url = canonicalPttavmProductUrl(c?.url);
    if (!c || !id || !url || idOf(url) !== id) {
      bump(dropped, "no_content_id");
      continue;
    }
    const title = text(c.name, 500);
    if (!title) {
      bump(dropped, "no_title");
      continue;
    }
    const price = pricing(c.priceInfo);
    if (!price) {
      bump(dropped, "price_unverified");
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    const images = imagesOf([c.image, ...list(c.images)]);
    const shop = obj(c.shop);
    const category = list(c.category_tree)
      .map((x) => text(obj(x)?.name, 100))
      .filter(Boolean);
    items.push({
      externalId: id,
      title,
      url,
      ...price,
      listPriceMinor: null,
      currency: "TRY",
      imageUrl: images[0] ?? null,
      imageUrls: images,
      brand: null,
      gtin: null,
      categoryRaw: category.join(" > ").slice(0, 500) || null,
      attributes: null,
      sellerExternalId: digits(shop?.id),
      sellerName: text(shop?.shop_name, 300),
      groupExternalId: null,
      variantExternalId: text(c.variantSku, 100),
      variantLabel: null,
      sourcePage: "listing_page",
      sourceObservedAt: input.observedAt,
    });
  }
  return {
    kind: "listing_page",
    unitKey,
    items,
    rawCount: products.length,
    structureFound: true,
    dropped,
  };
}

export function extractPttavmPage(input: PageInputs): ExtractedPage {
  const productUrl = canonicalPttavmProductUrl(input.url);
  const listing = isPttavmListingPath(input.url);
  const queries = productUrl || listing ? queriesOf(input.scriptTexts) : null;
  if (queries) {
    const detail = obj(queryData(queries, ["productDetail"])?.data);
    if (productUrl && detail) return productPage(input, detail);
    const results = queryData(queries, ["categoryInternal", "searchInternal"]);
    if (listing && Array.isArray(results?.products)) return listingPage(input, results);
  }
  const kind = productUrl ? "product_page" : listing ? "listing_page" : "unknown";
  return {
    kind,
    unitKey: productUrl ? idOf(productUrl) : listing,
    items: [],
    rawCount: 0,
    structureFound: false,
    dropped: {},
  };
}
