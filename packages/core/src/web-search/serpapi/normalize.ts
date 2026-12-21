/**
 * SerpApi ham yanıtı -> tipli harici ürün/teklif (docs/decisions/0321, Faz A). Saf: ağ/DB/ortam yok.
 *
 * İlke: eksik ya da tutarsız alan DOLDURULMAZ, tahmin edilmez. Geçersiz alan `null`/`invalid` olur;
 * yalnızca kimliği (başlık, ürün kimliği) olmayan satır düşürülür. Yalnızca `shopping_results` okunur:
 * `categorized_shopping_results` ("Yakındaki mağazalarda") bilerek yok sayılır.
 * Mağaza adresi mevcut `toSafePublicUrl` + `looksLikeProductPage` ile doğrulanır; adres hiçbir
 * koşulda üretilmez ya da düzeltilmez (izleme parametresi atılması dışında).
 */

import {
  LIVE_PROVIDER_SERPAPI,
  type LiveImage,
  type LiveLinkRejection,
  type LiveListedOffer,
  type LiveOffer,
  type LiveOfferSet,
  type LiveParseStats,
  type LivePrice,
  type LiveProduct,
  type LiveProductId,
  LiveResolveHandle,
  type LiveVariantGroup,
  liveOfferId,
  liveProductId,
  strictSellerKey,
} from "../live-types.ts";
import { parsePricesKurus, sanitizeDisplayText } from "../parse.ts";
import { looksLikeProductPage, toSafePublicUrl } from "../url-safety.ts";

const MAX_ROWS = 80;
const MAX_OFFERS = 20;
const MAX_VARIANT_GROUPS = 6;
const MAX_VARIANT_OPTIONS = 12;
const MAX_EXTENSIONS = 6;

const TRY_MARK = /₺|\bTL\b|\bTRY\b/i;
const PRODUCT_ID_SHAPE = /^[A-Za-z0-9_-]{4,64}$/;
const NEARBY_STORE = /yakındaki mağaza/i;
const GSTATIC_THUMB_HOST = /^encrypted-tbn\d\.gstatic\.com$/;
const TOKEN_SHAPE = /^[A-Za-z0-9_\-=.]{8,8192}$/;
const IMMERSIVE_ENGINE = "google_immersive_product";

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function text(value: unknown, max: number): string | null {
  return sanitizeDisplayText(value, max);
}

function rating(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 5
    ? value
    : null;
}

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

/** Sağlayıcının bildirdiği süre (sn). */
export function providerSeconds(json: Record<string, unknown>): number | null {
  const seconds = asRecord(json.search_metadata)?.total_time_taken;
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

/**
 * Fiyat: metin TRY işaretli ve tek tutar olmalı; sayısal alan varsa metinle (en çok 1 kuruş) uyuşmalı.
 * Uyuşmazlık, yabancı para birimi ya da belirsizlik `invalid` olur ve `kurus` null kalır (TL'ye çevrilmez).
 */
export function readPrice(textValue: unknown, extracted: unknown): LivePrice {
  const display = text(textValue, 40);
  if (display === null) return { kurus: null, status: "missing", text: null };
  if (!TRY_MARK.test(display)) return { kurus: null, status: "invalid", text: display };
  const found = parsePricesKurus(display);
  const kurus = found.length === 1 ? (found[0] as number) : null;
  if (kurus === null) return { kurus: null, status: "invalid", text: display };
  if (typeof extracted === "number" && Number.isFinite(extracted)) {
    if (Math.abs(Math.round(extracted * 100) - kurus) > 1) {
      return { kurus: null, status: "invalid", text: display };
    }
  }
  return { kurus, status: "listed", text: display };
}

function referencePrice(extracted: unknown): number | null {
  if (typeof extracted !== "number" || !Number.isFinite(extracted) || extracted <= 0) return null;
  const kurus = Math.round(extracted * 100);
  return Number.isSafeInteger(kurus) ? kurus : null;
}

function googleUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return host === "google.com" || /^(?:www\.)?google\.[a-z.]+$/.test(host)
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

/** Görsel adresleri yalnız beyaz listedeki sağlayıcı adreslerinden kabul edilir. */
function image(thumbnail: unknown, proxy: unknown): LiveImage | null {
  const thumb = httpsUrl(thumbnail);
  if (thumb && GSTATIC_THUMB_HOST.test(thumb.hostname)) {
    return { url: thumb.toString(), source: "provider_thumbnail" };
  }
  const via = httpsUrl(proxy);
  if (via && via.hostname === "serpapi.com" && via.pathname.startsWith("/images/")) {
    return { url: via.toString(), source: "provider_proxy" };
  }
  return null;
}

function httpsUrl(value: unknown): URL | null {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

/** `serpapi_immersive_product_api` -> tutamaç. Yalnız `serpapi.com` + beklenen motor + geçerli belirteç. */
function handleFrom(value: unknown): LiveResolveHandle | null {
  const url = httpsUrl(value);
  if (url?.hostname !== "serpapi.com" || url.pathname !== "/search.json") return null;
  const engine = url.searchParams.get("engine");
  const token = url.searchParams.get("page_token");
  if (engine !== IMMERSIVE_ENGINE || token === null || !TOKEN_SHAPE.test(token)) return null;
  return new LiveResolveHandle({ engine, page_token: token });
}

function bump(counts: Record<string, number>, reason: string): void {
  counts[reason] = (counts[reason] ?? 0) + 1;
}

export interface ShoppingParse {
  products: LiveProduct[];
  stats: LiveParseStats;
}

/**
 * `shopping_results` satırlarını ÜRÜNLERE gruplar. Aynı `product_id` farklı satıcı/fiyat/tutamaçla birçok
 * satırda gelir (gerçek veri: iPhone aramasında 27 satır = 10 ürün, belirteçler satır başına farklı): her
 * satır ayrı TEKLİFTİR ve düşürülmez. Yalnızca birebir aynı teklif (aynı ürün + mağaza + fiyat) tekrarı düşer.
 */
export function parseShoppingResults(json: unknown): ShoppingParse {
  const root = asRecord(json);
  const list = asArray(root?.shopping_results);
  const dropped: Record<string, number> = {};
  const byId = new Map<string, LiveProduct>();
  const offerIds = new Set<string>();
  let rows = 0;
  let offers = 0;
  let withPrice = 0;
  let withImage = 0;
  let withHandle = 0;

  for (const entry of list) {
    if (rows >= MAX_ROWS) {
      bump(dropped, "over_limit");
      continue;
    }
    const it = asRecord(entry);
    if (!it) {
      bump(dropped, "not_object");
      continue;
    }
    const title = text(it.title, 200);
    if (title === null) {
      bump(dropped, "missing_title");
      continue;
    }
    const providerProductId = typeof it.product_id === "string" ? it.product_id : null;
    if (providerProductId === null || !PRODUCT_ID_SHAPE.test(providerProductId)) {
      bump(dropped, "missing_product_id");
      continue;
    }
    rows++;

    const productId = liveProductId(LIVE_PROVIDER_SERPAPI, providerProductId);
    const seller = text(it.source, 80);
    const price = readPrice(it.price, it.extracted_price);
    const position = count(it.position);
    // Aynı ürün + mağaza + fiyat birebir tekrarı tek teklif sayılır; mağazası bilinmeyen satır sırayla ayrılır.
    const discriminator = `listed|${price.kurus ?? ""}|${seller === null ? (position ?? "") : ""}`;
    const id = liveOfferId(productId, strictSellerKey(seller ?? ""), discriminator);
    if (offerIds.has(id)) {
      bump(dropped, "duplicate_offer");
      continue;
    }
    offerIds.add(id);

    const extensions = asArray(it.extensions)
      .map((value) => text(value, 80))
      .filter((value): value is string => value !== null)
      .slice(0, MAX_EXTENSIONS);
    const pic = image(it.thumbnail, it.serpapi_thumbnail);
    const handle = handleFrom(it.serpapi_immersive_product_api);
    const offer: LiveListedOffer = {
      id,
      title,
      seller,
      price,
      referencePriceKurus: referencePrice(it.extracted_old_price),
      position,
      promoTag: text(it.tag, 40),
      secondHandCondition: text(it.second_hand_condition, 40),
      extensions,
      nearbyStore: extensions.some((value) => NEARBY_STORE.test(value)),
      image: pic,
      googlePage: googleUrl(it.product_link),
      handle,
    };
    offers++;
    if (price.status === "listed") withPrice++;
    if (pic) withImage++;
    if (handle) withHandle++;

    const existing = byId.get(providerProductId);
    if (existing) {
      existing.offers.push(offer);
      existing.multipleSources = existing.multipleSources || it.multiple_sources === true;
      existing.image ??= pic;
      existing.rating ??= rating(it.rating);
      existing.reviews ??= count(it.reviews);
    } else {
      byId.set(providerProductId, {
        id: productId,
        provider: LIVE_PROVIDER_SERPAPI,
        providerProductId,
        title,
        multipleSources: it.multiple_sources === true,
        image: pic,
        rating: rating(it.rating),
        reviews: count(it.reviews),
        offers: [offer],
      });
    }
  }

  const products = [...byId.values()];
  return {
    products,
    stats: {
      received: list.length,
      products: products.length,
      offers,
      dropped,
      withPrice,
      withImage,
      withHandle,
    },
  };
}

function linkOf(value: unknown): {
  url: string | null;
  host: string | null;
  key: string | null;
  rejected: LiveLinkRejection | null;
} {
  if (typeof value !== "string" || value.length === 0) {
    return { url: null, host: null, key: null, rejected: "missing" };
  }
  const safe = toSafePublicUrl(value);
  if (!safe) return { url: null, host: null, key: null, rejected: "unsafe_url" };
  if (!looksLikeProductPage(safe.url)) {
    return { url: null, host: safe.host, key: null, rejected: "not_product_page" };
  }
  return { url: safe.url, host: safe.host, key: safe.key, rejected: null };
}

function variants(value: unknown): LiveVariantGroup[] {
  const groups: LiveVariantGroup[] = [];
  for (const entry of asArray(value).slice(0, MAX_VARIANT_GROUPS)) {
    const group = asRecord(entry);
    const title = text(group?.title, 40);
    if (!group || title === null) continue;
    const options = asArray(group.items)
      .map((item) => text(asRecord(item)?.name, 60))
      .filter((name): name is string => name !== null)
      .slice(0, MAX_VARIANT_OPTIONS);
    groups.push({ title, options });
  }
  return groups;
}

/** `google_immersive_product` yanıtı -> mağaza teklifleri. `productId` çağıranın bildiği ürün kimliğidir. */
export function parseImmersiveResults(
  json: unknown,
  productId: LiveProductId,
  meta: { wallMs: number },
): LiveOfferSet {
  const root = asRecord(json);
  const product = asRecord(root?.product_results);
  const seen = new Set<string>();
  const offers: LiveOffer[] = [];

  for (const entry of asArray(product?.stores)) {
    if (offers.length >= MAX_OFFERS) break;
    const store = asRecord(entry);
    const seller = text(store?.name, 80);
    if (!store || seller === null) continue;
    const link = linkOf(store.link);
    const title = text(store.title, 200);
    const price = readPrice(store.price, store.extracted_price);
    const total = readPrice(store.total, store.extracted_total);
    // Aynı mağaza farklı varyantla birden çok kez gelebilir: adres (yoksa başlık+fiyat) ayırt eder.
    const discriminator = link.key ?? `${title ?? ""}|${price.kurus ?? ""}`;
    const id = liveOfferId(productId, strictSellerKey(seller), discriminator);
    if (seen.has(id)) continue;
    seen.add(id);
    offers.push({
      id,
      productId,
      seller,
      title,
      price,
      shippingText: text(store.shipping, 60),
      totalKurus: total.kurus,
      rating: rating(store.rating),
      reviews: count(store.reviews),
      details: asArray(store.details_and_offers)
        .map((value) => text(value, 80))
        .filter((value): value is string => value !== null)
        .slice(0, 6),
      url: link.url,
      urlHost: link.host,
      urlRejected: link.rejected,
    });
  }

  const next = product?.stores_next_page_token;
  return {
    productId,
    title: text(product?.title, 200),
    brand: text(product?.brand, 60),
    priceRangeText: text(product?.price_range, 40),
    offers,
    hasMoreStores: typeof next === "string" && next.length > 0,
    variants: variants(product?.variants),
    meta: { wallMs: meta.wallMs, providerSeconds: root ? providerSeconds(root) : null },
  };
}
