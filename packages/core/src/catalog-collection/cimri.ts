/**
 * Cimri product page parsing (decision 0385). Pure and browser-safe: the collector extension
 * passes the page's JSON-LD objects and the price history response; nothing is fetched here.
 */
import { decimalToKurus } from "./parse-helpers.ts";

const BASE = "https://www.cimri.com";
/** Longest history the source returns today; anything longer is not the shape we know. */
const MAX_DAYS = 400;

export type MarketOffer = {
  url: string;
  merchant: string;
  seller: string | null;
  price: number;
  inStock: boolean | null;
  condition: string | null;
};

export type MarketRecord = {
  source: "cimri";
  externalId: string;
  url: string;
  name: string;
  brand: string | null;
  category: string | null;
  gtin: string | null;
  images: string[];
  attributes: { name: string; value: string }[];
  offers: MarketOffer[];
  /** ["YYYY-MM-DD", kurus], oldest first; days without a price are absent. */
  history: [string, number][];
  observedAt: string;
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v]);

/** Product path on the listing: `/<category>/<slug>-fiyatlari,<id>`. */
export function cimriProductId(path: string): string | null {
  return /^\/[a-z0-9-]+\/[a-z0-9-]+-fiyatlari,(\d+)$/.exec(path)?.[1] ?? null;
}

/**
 * `prices[0]` is `lastDay`, each next entry is one day older; 0 means no price that day.
 */
export function cimriHistory(response: unknown): [string, number][] {
  const data = obj(obj(obj(response).data).priceHistoryV2);
  const lastDay = str(data.lastDay);
  const prices = list(data.prices);
  const end = lastDay && /^\d{4}-\d{2}-\d{2}$/.test(lastDay) ? Date.parse(lastDay) : Number.NaN;
  if (Number.isNaN(end) || prices.length > MAX_DAYS) return [];
  const out: [string, number][] = [];
  for (let i = prices.length - 1; i >= 0; i--) {
    const price = decimalToKurus(prices[i]);
    if (price !== null)
      out.push([new Date(end - i * 86_400_000).toISOString().slice(0, 10), price]);
  }
  return out;
}

function offer(raw: unknown): MarketOffer | null {
  const o = obj(raw);
  const price = o.priceCurrency === "TRY" ? decimalToKurus(o.price) : null;
  const sellerName = str(obj(o.seller).name);
  let url: URL;
  try {
    url = new URL(String(o.url));
  } catch {
    return null;
  }
  if (price === null || !sellerName || url.protocol !== "https:") return null;
  // "Hepsiburada/Anzar" -> store and marketplace seller.
  const [merchant = sellerName, ...seller] = sellerName.split("/");
  const availability = str(o.availability);
  return {
    url: url.href,
    merchant,
    seller: seller.join("/") || null,
    price,
    inStock: availability ? availability.endsWith("InStock") : null,
    condition: str(o.itemCondition)?.split("/").pop() ?? null,
  };
}

/** Returns null when the page is not a product page of the given path. */
export function cimriRecord(input: {
  path: string;
  jsonLd: unknown[];
  history: unknown;
  observedAt: string;
}): MarketRecord | null {
  const externalId = cimriProductId(input.path);
  const product = input.jsonLd
    .flatMap(list)
    .map(obj)
    .find((x) => x["@type"] === "Product");
  const name = str(product?.name);
  if (!externalId || !product || !name || String(product.sku) !== externalId) return null;
  return {
    source: "cimri",
    externalId,
    url: `${BASE}${input.path}`,
    name,
    brand: str(obj(product.brand).name),
    category: str(product.category),
    gtin: str(product.gtin13) ?? str(product.gtin),
    images: list(product.image)
      .map(str)
      .filter((i): i is string => i?.startsWith("https://") ?? false),
    attributes: list(product.additionalProperty).flatMap((p) => {
      const key = str(obj(p).name);
      const value = obj(p).value;
      return key && value != null ? [{ name: key, value: String(value) }] : [];
    }),
    offers: list(obj(product.offers).offers)
      .map(offer)
      .filter((o): o is MarketOffer => o !== null),
    history: cimriHistory(input.history),
    observedAt: input.observedAt,
  };
}
