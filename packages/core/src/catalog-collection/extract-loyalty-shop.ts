/**
 * Gratis ve Rossmann cikaricilari (karar 0249). Gorunen ogeler + JSON-LD; ag istegi yok.
 *
 * Fiyat kurali: magaza karti fiyati ("Gold&Platinum", "Rossmann Card ile") kosulludur; ne satis
 * ne sepet fiyati olarak kaydedilir. Karttan once TEK tutar yoksa kayit alinmaz.
 */
import type {
  DropReason,
  TrendyolExtractedPage as ExtractedPage,
  TrendyolIntakeItem as IntakeItem,
} from "./extract-trendyol.ts";
import { decimalToKurus, isRecord } from "./parse-helpers.ts";

export const GRATIS_ORIGIN = "https://www.gratis.com";
export const ROSSMANN_ORIGIN = "https://www.rossmann.com.tr";

export interface ShopElement {
  readonly textContent: string | null;
  readonly parentElement?: ShopElement | null;
  getAttribute(name: string): string | null;
  querySelectorAll(selector: string): ArrayLike<ShopElement>;
}
export interface ShopDom {
  querySelectorAll(selector: string): ArrayLike<unknown>;
}
export interface ShopInputs {
  url: string;
  observedAt: string;
  jsonLdTexts: readonly string[];
  dom: ShopDom;
}

interface Shop {
  origin: string;
  imageHost: string;
  productPath: RegExp;
  listingPath: RegExp;
  loyalty: RegExp;
  /** Urun sayfasinda gorunen satis fiyati. */
  shownPrice: string;
}

const GRATIS: Shop = {
  origin: GRATIS_ORIGIN,
  imageHost: "api.gratis.retter.io",
  productPath: /^\/(?:[a-z0-9-]+\/)?[a-z0-9-]+-p-([0-9]{1,20})$/,
  listingPath: /^\/(?:[a-z0-9-]+\/)?[a-z0-9-]+-[cb]-[0-9]{1,10}$/,
  loyalty: /Gold\s*&\s*Platinum/i,
  shownPrice: 'p[class*="text-[32px]"]',
};

const ROSSMANN: Shop = {
  origin: ROSSMANN_ORIGIN,
  imageHost: "cdn.rossmann.com.tr",
  productPath: /^\/[a-z0-9-]+-p-([a-z0-9]{4,30})$/,
  // Kategori adresinin eki yoktur; liste oldugunu urun kartlari belirler.
  listingPath:
    /^\/(?!customer|checkout|wishlist|magazalar|kataloglar|rossmann-politikalari|catalogsearch)[a-z0-9-]+(?:\/[a-z0-9-]+){0,2}$/,
  loyalty: /Rossmann\s*Card/i,
  shownPrice: "div.text-rossGray-300",
};

type Json = Record<string, unknown>;

const obj = (v: unknown): Json | null => (isRecord(v) ? v : null);
const text = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
const all = (root: ShopDom, selector: string) =>
  Array.from(root.querySelectorAll(selector) as ArrayLike<ShopElement>);

/** Metindeki tum TL tutarlari (kurus). "609, 00 TL" ve "1.199,00TL" bicimleri. */
export function tlAmounts(value: string): number[] {
  const out: number[] = [];
  for (const m of value.matchAll(/([0-9]{1,3}(?:\.[0-9]{3})+|[0-9]+),\s*([0-9]{2})\s*TL/g)) {
    const kurus = decimalToKurus(Number(`${(m[1] as string).replace(/\./g, "")}.${m[2]}`));
    if (kurus != null) out.push(kurus);
  }
  return out;
}

/** Kart fiyati etiketinden ONCEKI tek tutar; belirsizse null. */
function sellingPrice(shop: Shop, value: string): number | null {
  const found = tlAmounts(value.split(shop.loyalty)[0] ?? "");
  return found.length === 1 && (found[0] as number) > 0 ? (found[0] as number) : null;
}

function canonical(shop: Shop, raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const u = new URL(raw, shop.origin);
    if (u.origin !== shop.origin || !shop.productPath.test(u.pathname)) return null;
    return `${shop.origin}${u.pathname}`;
  } catch {
    return null;
  }
}

const idOf = (url: string | null) => url?.match(/.*-p-([a-z0-9]+)$/)?.[1] ?? null;

function listingPathOf(shop: Shop, raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.origin !== shop.origin || shop.productPath.test(u.pathname)) return null;
    return shop.listingPath.test(u.pathname) ? u.pathname.slice(0, 200) : null;
  } catch {
    return null;
  }
}

function imageOf(shop: Shop, raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname === shop.imageHost ? u.toString() : null;
  } catch {
    return null;
  }
}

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

function item(
  fields: Pick<IntakeItem, "externalId" | "title" | "url" | "priceMinor" | "sourcePage">,
  image: string | null,
  observedAt: string,
  extra: Partial<IntakeItem> = {},
): IntakeItem {
  return {
    ...fields,
    listPriceMinor: null,
    basketPriceMinor: null,
    currency: "TRY",
    imageUrl: image,
    imageUrls: image ? [image] : [],
    brand: null,
    gtin: null,
    categoryRaw: null,
    attributes: null,
    sellerExternalId: null,
    sellerName: null,
    groupExternalId: null,
    variantExternalId: null,
    variantLabel: null,
    sourceObservedAt: observedAt,
    ...extra,
  };
}

function productPage(shop: Shop, input: ShopInputs, url: string, product: Json): ExtractedPage {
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
  const offer = obj(product.offers);
  // Sayfa ici gezinmede JSON-LD eski kalabilir.
  if (canonical(shop, offer?.url) !== url) {
    bump(dropped, "stale_embedded_data");
    return done([]);
  }
  const title = text(product.name, 500);
  if (!title) {
    bump(dropped, "no_title");
    return done([]);
  }
  if (offer?.priceCurrency !== "TRY") {
    bump(dropped, "not_try");
    return done([]);
  }
  const declared = Number(offer.price);
  const shown = tlAmounts(all(input.dom, shop.shownPrice)[0]?.textContent ?? "")[0];
  if (!(declared > 0) || shown !== decimalToKurus(declared)) {
    bump(dropped, "price_unverified");
    return done([]);
  }
  const crumbs = jsonLdOf(input.jsonLdTexts, "BreadcrumbList")?.itemListElement;
  const category = (Array.isArray(crumbs) ? crumbs.slice(1) : [])
    .map((c) => text(obj(c)?.name, 100))
    .filter((name) => name && name !== title);
  const image = imageOf(shop, Array.isArray(product.image) ? product.image[0] : product.image);
  return done([
    item(
      { externalId: id, title, url, priceMinor: shown, sourcePage: "product_page" },
      image,
      input.observedAt,
      {
        brand: text(obj(product.brand)?.name, 200),
        categoryRaw: category.join(" > ").slice(0, 500) || null,
      },
    ),
  ]);
}

interface Card {
  href: string | null;
  title: string | null;
  priceText: string;
  image: string | null;
}

/** Rossmann: her urun `data-product-sku` tasiyan bir kutudur. */
function rossmannCards(dom: ShopDom): Card[] {
  return all(dom, "div.product-item[data-product-sku]").map((box) => {
    const links = all(box, 'a[href*="-p-"]');
    const name = all(box, "a.product-item-link")[0]?.textContent?.trim() ?? null;
    const brand = links.map((a) => a.textContent?.trim()).find((t) => t && t !== name);
    return {
      href: links[0]?.getAttribute("href") ?? null,
      title: name && brand && !name.startsWith(brand) ? `${brand} ${name}` : name,
      priceText: box.textContent ?? "",
      image: all(box, "img")[0]?.getAttribute("src") ?? null,
    };
  });
}

/** Gratis: fiyat baglantinin disindadir; tek urunlu en yakin ust kutu kart sayilir. */
function gratisCards(dom: ShopDom): Card[] {
  return all(dom, 'a[href*="-p-"]').map((link) => {
    const href = link.getAttribute("href");
    let box: ShopElement | null | undefined = link;
    for (let depth = 0; box && depth < 5; depth += 1) {
      if (tlAmounts(box.textContent ?? "").length > 0) break;
      box = box.parentElement;
    }
    const others = box
      ? all(box, 'a[href*="-p-"]').some((a) => a.getAttribute("href") !== href)
      : true;
    const image = all(link, "img")
      .filter((i) => i.getAttribute("alt"))
      .find((i) => /getImage\//.test(i.getAttribute("src") ?? ""));
    return {
      href,
      title: image?.getAttribute("alt") ?? null,
      priceText: others ? "" : (box?.textContent ?? ""),
      image: image?.getAttribute("src") ?? null,
    };
  });
}

function listingPage(shop: Shop, input: ShopInputs, cards: Card[]): ExtractedPage {
  const dropped: Partial<Record<DropReason, number>> = {};
  const items: IntakeItem[] = [];
  const seen = new Set<string>();
  for (const card of cards) {
    const url = canonical(shop, card.href);
    const id = idOf(url);
    if (!url || !id) {
      bump(dropped, "no_content_id");
      continue;
    }
    if (seen.has(id)) continue;
    const title = text(card.title, 500);
    if (!title) {
      bump(dropped, "no_title");
      continue;
    }
    const price = sellingPrice(shop, card.priceText);
    if (price == null) {
      bump(dropped, "price_unverified");
      continue;
    }
    seen.add(id);
    items.push(
      item(
        { externalId: id, title, url, priceMinor: price, sourcePage: "listing_page" },
        imageOf(shop, card.image),
        input.observedAt,
      ),
    );
  }
  return {
    kind: "listing_page",
    unitKey: listingPathOf(shop, input.url),
    items,
    rawCount: cards.length,
    structureFound: true,
    dropped,
  };
}

function extract(shop: Shop, input: ShopInputs, cardsOf: (dom: ShopDom) => Card[]): ExtractedPage {
  const productUrl = canonical(shop, input.url);
  const listing = listingPathOf(shop, input.url);
  if (productUrl) {
    const product = jsonLdOf(input.jsonLdTexts, "Product");
    if (product) return productPage(shop, input, productUrl, product);
  } else if (listing) {
    const cards = cardsOf(input.dom);
    if (cards.length > 0) return listingPage(shop, input, cards);
  }
  // Eksiz kategori adresli sitede kartsiz sayfa bilgi sayfasi olabilir: toplama birimi degil.
  const kind = productUrl
    ? "product_page"
    : listing && shop === GRATIS
      ? "listing_page"
      : "unknown";
  return {
    kind,
    unitKey: productUrl ? idOf(productUrl) : listing,
    items: [],
    rawCount: 0,
    structureFound: false,
    dropped: {},
  };
}

export const canonicalGratisProductUrl = (raw: unknown) => canonical(GRATIS, raw);
export const canonicalRossmannProductUrl = (raw: unknown) => canonical(ROSSMANN, raw);
export const isGratisListingPath = (raw: string) => listingPathOf(GRATIS, raw);
export const isRossmannListingPath = (raw: string) => listingPathOf(ROSSMANN, raw);
export const extractGratisPage = (input: ShopInputs) => extract(GRATIS, input, gratisCards);
export const extractRossmannPage = (input: ShopInputs) => extract(ROSSMANN, input, rossmannCards);
