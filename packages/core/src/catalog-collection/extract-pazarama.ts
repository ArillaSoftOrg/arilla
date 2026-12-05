/**
 * Pazarama cikaricisi (karar 0242). Gomulu veri (`window.__NUXT__`) calistirilmadan okunamaz ve
 * eklentide `eval` yasaktir; bu yuzden ACIK SAYFADA GORUNEN ogeler ve JSON-LD okunur. Ag istegi yok.
 *
 * Fiyat kurali: "Sepette" fiyati sepet fiyatidir; satis fiyati onun ustundeki fiyattir. Urun
 * sayfasinda JSON-LD fiyati (sepet fiyatini verir) yalniz capraz denetimdir.
 */
import type {
  DropReason,
  TrendyolExtractedPage as ExtractedPage,
  TrendyolIntakeItem as IntakeItem,
} from "./extract-trendyol.ts";
import { decimalToKurus, isRecord } from "./parse-helpers.ts";

export const PAZARAMA_ORIGIN = "https://www.pazarama.com";
const IMAGE_HOST = "img.pzrmcdn.com";
const PRODUCT_PATH = /^\/[a-z0-9-]+-p-([A-Za-z0-9_-]{2,100})$/;
const LISTING_PATH = /^\/(?:[a-z0-9-]+\/)?[a-z0-9-]+-k-K[0-9]{1,10}$/;
const CARD_PRICE = '[data-testid="base-product-card-price-container"]';
const PRICE_TEXT = /^([0-9]{1,3}(?:\.[0-9]{3})*|[0-9]+)(,[0-9]{1,2})?\s*TL$/;

/** DOM'un kullanilan alt kumesi (testte sahte ogeyle sinanir). */
export interface DomElement {
  readonly textContent: string | null;
  getAttribute(name: string): string | null;
  querySelectorAll(selector: string): ArrayLike<DomElement>;
}
export interface DomRoot {
  querySelectorAll(selector: string): ArrayLike<unknown>;
}

type Json = Record<string, unknown>;

const obj = (v: unknown): Json | null => (isRecord(v) ? v : null);
const text = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
const all = (root: DomRoot, selector: string) =>
  Array.from(root.querySelectorAll(selector) as ArrayLike<DomElement>);

export function pazaramaMoney(v: unknown): number | null {
  const m = typeof v === "string" ? PRICE_TEXT.exec(v.trim()) : null;
  if (!m) return null;
  const value = Number(`${(m[1] as string).replace(/\./g, "")}${(m[2] ?? "").replace(",", ".")}`);
  return value > 0 ? decimalToKurus(value) : null;
}

export function canonicalPazaramaProductUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const u = new URL(raw, PAZARAMA_ORIGIN);
    if (u.origin !== PAZARAMA_ORIGIN || !PRODUCT_PATH.test(u.pathname)) return null;
    return `${PAZARAMA_ORIGIN}${u.pathname}`;
  } catch {
    return null;
  }
}

/** Son `-p-` parcasindan sonrasi. */
const idOf = (url: string | null) => url?.match(/.*-p-([A-Za-z0-9_-]+)$/)?.[1] ?? null;

export function isPazaramaListingPath(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.origin !== PAZARAMA_ORIGIN) return null;
    return u.pathname === "/arama" || LISTING_PATH.test(u.pathname)
      ? u.pathname.slice(0, 200)
      : null;
  } catch {
    return null;
  }
}

function imageOf(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname === IMAGE_HOST ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Gorunen fiyatlar -> satis + sepet. "Sepette" yazisi yoksa tek fiyat olmali. */
function pricing(
  shown: number | null,
  basket: number | null,
  hasBasketLabel: boolean,
): { priceMinor: number; basketPriceMinor: number | null } | null {
  if (shown == null) return null;
  if (!hasBasketLabel) return basket == null ? { priceMinor: shown, basketPriceMinor: null } : null;
  return basket != null && basket < shown ? { priceMinor: shown, basketPriceMinor: basket } : null;
}

const leafText = (root: DomElement, selector: string): string[] =>
  all(root, selector).map((e) => (e.textContent ?? "").trim());

function jsonLdOf(texts: readonly string[], type: string): Json | null {
  for (const raw of texts) {
    try {
      const parsed = obj(JSON.parse(raw));
      if (parsed?.["@type"] === type) return parsed;
    } catch {}
  }
  return null;
}

function bump(d: Partial<Record<DropReason, number>>, r: DropReason) {
  d[r] = (d[r] ?? 0) + 1;
}

const base = (
  externalId: string,
  title: string,
  url: string,
  observedAt: string,
): Omit<IntakeItem, "priceMinor" | "basketPriceMinor" | "sourcePage"> => ({
  externalId,
  title,
  url,
  listPriceMinor: null,
  currency: "TRY",
  imageUrl: null,
  imageUrls: [],
  brand: null,
  // Adresteki kod barkod ya da satici kodu olabilir; GTIN uydurulmaz.
  gtin: null,
  categoryRaw: null,
  attributes: null,
  sellerExternalId: null,
  sellerName: null,
  groupExternalId: null,
  variantExternalId: null,
  variantLabel: null,
  sourceObservedAt: observedAt,
});

export interface PazaramaInputs {
  url: string;
  observedAt: string;
  jsonLdTexts: readonly string[];
  dom: DomRoot;
}

function productPage(input: PazaramaInputs, url: string, product: Json): ExtractedPage {
  const dropped: Partial<Record<DropReason, number>> = {};
  const id = idOf(url) as string;
  const done = (items: IntakeItem[]): ExtractedPage => ({
    kind: "product_page",
    unitKey: id,
    items,
    rawCount: 1,
    structureFound: true,
    dropped,
  });
  if (canonicalPazaramaProductUrl(product.url) !== url) {
    bump(dropped, "stale_embedded_data");
    return done([]);
  }
  const title = text(product.name, 500);
  if (!title) {
    bump(dropped, "no_title");
    return done([]);
  }
  const offer = obj(product.offers);
  if (offer?.priceCurrency !== "TRY") {
    bump(dropped, "not_try");
    return done([]);
  }
  const discount = all(input.dom, '[data-testid="product-card-discount"]')[0];
  const basket = discount ? pazaramaMoney(leafText(discount, "div.text-4xl")[0]) : null;
  const price = pricing(
    pazaramaMoney(
      (
        all(input.dom, "p.text-4xl")[0] ??
        // "Son N Gunun En Dusuk Fiyati" rozetli urunde asil fiyat bu ogededir.
        all(input.dom, "p.text-lg.font-bold.text-red-600")[0]
      )?.textContent?.trim(),
    ),
    basket,
    Boolean(discount),
  );
  // Gorunen son fiyat sayfanin yapilandirilmis verisiyle ayni degilse okuma guvenilmez.
  const declared = typeof offer.price === "number" ? decimalToKurus(offer.price) : null;
  if (!price || declared !== (price.basketPriceMinor ?? price.priceMinor)) {
    bump(dropped, "price_unverified");
    return done([]);
  }
  const image = imageOf(product.image);
  const crumbs = jsonLdOf(input.jsonLdTexts, "BreadcrumbList")?.itemListElement;
  const category = (Array.isArray(crumbs) ? crumbs.slice(1) : [])
    .map(obj)
    // Son "<marka> <kategori>" kirintisi iki parcali yoldur; kategori sayilmaz.
    .filter((c) => !/pazarama\.com\/[^/]+\//.test(String(c?.item)))
    .map((c) => text(c?.name, 100))
    .filter(Boolean);
  return done([
    {
      ...base(id, title, url, input.observedAt),
      ...price,
      imageUrl: image,
      imageUrls: image ? [image] : [],
      brand: text(obj(product.brand)?.name, 200),
      categoryRaw: category.join(" > ").slice(0, 500) || null,
      sellerName: text(offer.seller, 300),
      sourcePage: "product_page",
    },
  ]);
}

function listingPage(input: PazaramaInputs, cards: DomElement[]): ExtractedPage {
  const dropped: Partial<Record<DropReason, number>> = {};
  const items: IntakeItem[] = [];
  const seen = new Set<string>();
  for (const card of cards) {
    const url = canonicalPazaramaProductUrl(card.getAttribute("href"));
    const id = idOf(url);
    if (!url || !id) {
      bump(dropped, "no_content_id");
      continue;
    }
    const title = text(card.getAttribute("title"), 500);
    if (!title) {
      bump(dropped, "no_title");
      continue;
    }
    const box = all(card, CARD_PRICE)[0] as DomElement;
    const shown =
      leafText(box, "p")
        .map(pazaramaMoney)
        .find((v) => v != null) ?? null;
    const basket =
      leafText(box, "div")
        .map(pazaramaMoney)
        .find((v) => v != null) ?? null;
    const price = pricing(shown, basket, leafText(box, "span").includes("Sepette"));
    if (!price) {
      bump(dropped, "price_unverified");
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    const image = imageOf(
      all(card, '[data-testid="product-card-image-list"] img')[0]?.getAttribute("src"),
    );
    items.push({
      ...base(id, title, url, input.observedAt),
      ...price,
      imageUrl: image,
      imageUrls: image ? [image] : [],
      sourcePage: "listing_page",
    });
  }
  let unitKey: string | null = null;
  try {
    unitKey = new URL(input.url).pathname.slice(0, 200) || null;
  } catch {}
  return {
    kind: "listing_page",
    unitKey,
    items,
    rawCount: cards.length,
    structureFound: true,
    dropped,
  };
}

export function extractPazaramaPage(input: PazaramaInputs): ExtractedPage {
  const productUrl = canonicalPazaramaProductUrl(input.url);
  const listing = isPazaramaListingPath(input.url);
  if (productUrl) {
    const product = jsonLdOf(input.jsonLdTexts, "Product");
    if (product) return productPage(input, productUrl, product);
  } else if (listing) {
    const cards = all(input.dom, 'a[href*="-p-"]').filter((a) => all(a, CARD_PRICE).length > 0);
    if (cards.length > 0) return listingPage(input, cards);
  }
  return {
    kind: productUrl ? "product_page" : listing ? "listing_page" : "unknown",
    unitKey: productUrl ? idOf(productUrl) : listing,
    items: [],
    rawCount: 0,
    structureFound: false,
    dropped: {},
  };
}
