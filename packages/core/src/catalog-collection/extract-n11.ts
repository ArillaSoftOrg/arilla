/**
 * n11 cikaricisi (karar 0240). Sayfanin satir ici `window.model` nesnesini okur; ag istegi atmaz.
 * Yalniz asagida adi gecen alanlar alinir: `window.model` oturum belirteci ve alici bilgisi de
 * tasir, onlara DOKUNULMAZ.
 *
 * Fiyat kurali (0118 ile ayni): "Sepette" kosullu fiyat satis fiyati degildir.
 */

import type { DomRoot } from "./extract-pazarama.ts";
import {
  type DropReason,
  type TrendyolExtractedPage as ExtractedPage,
  type TrendyolIntakeItem as IntakeItem,
  type TrendyolPageInputs as PageInputs,
  trendyolGtin as validGtin,
} from "./extract-trendyol.ts";
import { decimalToKurus, isRecord, jsonValueAfter } from "./parse-helpers.ts";

export const N11_ORIGIN = "https://www.n11.com";
const IMAGE_HOST = "n11scdn.akamaized.net";
const MAX_IMAGES = 6;
const MAX_ATTRIBUTES = 40;
const PRODUCT_PATH = /^\/urun\/[^/]+-([0-9]{1,20})$/;
/** Liste olamayacak ilk yol parcalari (hesap, sepet, odeme, yardim ...). */
const NON_LISTING =
  /^(urun|hesabim|sepetim|sepet|odeme|siparis|giris|giris-yap|uye|uye-ol|favorilerim|yardim|destek|magaza|kampanyalar)$/;

type Json = Record<string, unknown>;

const obj = (v: unknown): Json | null => (isRecord(v) ? v : null);
const text = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
const digits = (v: unknown): string | null =>
  (typeof v === "number" || typeof v === "string") && /^[0-9]{1,20}$/.test(String(v))
    ? String(v)
    : null;

/** Sayi (TL) ya da "44.310,81 TL" bicimli metin -> kurus. */
export function n11Money(v: unknown): number | null {
  if (typeof v === "number") return v > 0 ? decimalToKurus(v) : null;
  const m =
    typeof v === "string"
      ? /^([0-9]{1,3}(?:\.[0-9]{3})*|[0-9]+)(,[0-9]{1,2})?\s*TL$/.exec(v.trim())
      : null;
  if (!m) return null;
  const value = Number(`${(m[1] as string).replace(/\./g, "")}${(m[2] ?? "").replace(",", ".")}`);
  return value > 0 ? decimalToKurus(value) : null;
}

/** `https://www.n11.com/urun/<slug>-<id>` (sorgu yok); urun adresi degilse null. */
export function canonicalN11ProductUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const u = new URL(raw, N11_ORIGIN);
    if (u.origin !== N11_ORIGIN || !PRODUCT_PATH.test(u.pathname)) return null;
    return `${N11_ORIGIN}${u.pathname}`;
  } catch {
    return null;
  }
}

const idOf = (url: string | null) => url?.match(/-([0-9]{1,20})$/)?.[1] ?? null;

/** Kategori/marka/arama liste yolu; degilse null. */
export function isN11ListingPath(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.origin !== N11_ORIGIN) return null;
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts.length < 1 || parts.length > 3 || NON_LISTING.test(parts[0] as string)) return null;
    return parts.every((p) => /^[a-z0-9-]+$/.test(p)) ? u.pathname.slice(0, 200) : null;
  } catch {
    return null;
  }
}

function modelOf(scriptTexts: readonly string[]): Json | null {
  for (const script of scriptTexts) {
    const start = /window\.model\s*=\s*\{/.exec(script);
    if (start) return obj(jsonValueAfter(script.slice(start.index + start[0].length - 1), "{"));
  }
  return null;
}

function imagesOf(list: readonly unknown[]): string[] {
  const out: string[] = [];
  for (const raw of list) {
    if (typeof raw !== "string") continue;
    try {
      const u = new URL(raw.replace("{0}", "640"));
      if (u.protocol === "https:" && u.hostname === IMAGE_HOST && !out.includes(u.toString())) {
        out.push(u.toString());
      }
    } catch {}
    if (out.length >= MAX_IMAGES) break;
  }
  return out;
}

function attributesOf(raw: unknown): Record<string, string> | null {
  if (!Array.isArray(raw)) return null;
  const out: Record<string, string> = {};
  for (const entry of raw) {
    const e = obj(entry);
    const key = text(e?.key, 80);
    const value = text(e?.value, 200);
    if (!key || !value || key in out) continue;
    out[key] = value;
    if (Object.keys(out).length >= MAX_ATTRIBUTES) break;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function bump(d: Partial<Record<DropReason, number>>, r: DropReason) {
  d[r] = (d[r] ?? 0) + 1;
}

/** Urun sayfasi girdisi: gomulu veri + ekrandaki fiyat ogeleri. */
export type N11Inputs = PageInputs & { dom?: DomRoot };

type Shown = { textContent: string | null };

const shownText = (dom: DomRoot | undefined, selector: string): string | null =>
  (Array.from(dom?.querySelectorAll(selector) ?? []) as Shown[])[0]?.textContent?.trim() ?? null;

/** JSON-LD'deki ustu cizili (`ListPrice`) deger; yoksa null. */
function declaredListPrice(texts: readonly string[]): number | null {
  for (const t of texts) {
    const m = /ListPrice"\s*,\s*"price"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)/.exec(t);
    if (m) return decimalToKurus(Number(m[1]));
  }
  return null;
}

/**
 * Karar 0240 eki: gomulu veri sepet indirimini satis fiyatindan ayirmiyor. Ustu cizili bir deger
 * varsa fiyat ancak ekrandaki "SEPETTE" etiketi ve iki fiyatla dogrulanir; yoksa kayit alinmaz.
 */
function productPrices(
  input: N11Inputs,
  shown: number | null,
): { priceMinor: number; basketPriceMinor: number | null } | null {
  if (shown == null) return null;
  const badge = /sepet/i.test(shownText(input.dom, ".price-wrapper .price-badge") ?? "");
  const listed = declaredListPrice(input.jsonLdTexts);
  if (!badge) {
    return listed != null && listed > shown ? null : { priceMinor: shown, basketPriceMinor: null };
  }
  const old = n11Money(shownText(input.dom, ".price-wrapper .oldPrice"));
  const basket = n11Money(shownText(input.dom, ".price-wrapper ins"));
  return old != null && basket === shown && old > shown
    ? { priceMinor: old, basketPriceMinor: shown }
    : null;
}

function productPage(input: N11Inputs, product: Json): ExtractedPage {
  const dropped: Partial<Record<DropReason, number>> = {};
  const url = canonicalN11ProductUrl(input.url);
  const id = idOf(url);
  const done = (items: IntakeItem[]): ExtractedPage => ({
    kind: "product_page",
    unitKey: id,
    items,
    rawCount: 1,
    structureFound: true,
    dropped,
  });
  if (!url || !id) {
    bump(dropped, "no_content_id");
    return done([]);
  }
  // Sayfa ici gezinmede gomulu veri eski kalabilir.
  if (digits(product.groupId) !== id) {
    bump(dropped, "stale_embedded_data");
    return done([]);
  }
  const title = text(product.title, 500);
  if (!title) {
    bump(dropped, "no_title");
    return done([]);
  }
  const prices = productPrices(input, n11Money(product.priceFloat));
  if (!prices || product.availableToBuy === false || product.secondHand === true) {
    bump(dropped, "price_unverified");
    return done([]);
  }
  const images = imagesOf(
    Array.isArray(product.images) ? product.images.map((i) => obj(i)?.path) : [],
  );
  const seller = obj(product.seller);
  const skuId = digits(product.defaultSkuId);
  const breadcrumb = Array.isArray(product.breadcrumb)
    ? product.breadcrumb.map((b) => text(obj(b)?.name, 100)).filter(Boolean)
    : [];
  return done([
    {
      externalId: id,
      title,
      url,
      priceMinor: prices.priceMinor,
      listPriceMinor:
        prices.basketPriceMinor == null && (n11Money(product.oldPrice) ?? 0) > prices.priceMinor
          ? n11Money(product.oldPrice)
          : null,
      basketPriceMinor: prices.basketPriceMinor,
      currency: "TRY",
      imageUrl: images[0] ?? null,
      imageUrls: images,
      brand: text(product.productBrand, 200),
      gtin: validGtin(product.defaultGtin),
      categoryRaw: breadcrumb.join(" > ").slice(0, 500) || null,
      attributes: attributesOf(product.productAttributes),
      sellerExternalId: digits(seller?.id),
      sellerName: text(seller?.nickName, 300),
      groupExternalId: null,
      variantExternalId: skuId,
      variantLabel: null,
      sourcePage: "product_page",
      sourceObservedAt: input.observedAt,
    },
  ]);
}

function listingPage(input: PageInputs, results: readonly unknown[]): ExtractedPage {
  const dropped: Partial<Record<DropReason, number>> = {};
  const items: IntakeItem[] = [];
  const seen = new Set<string>();
  for (const raw of results) {
    const c = obj(raw);
    const url = canonicalN11ProductUrl(c?.url);
    const id = idOf(url);
    if (!c || !url || !id) {
      bump(dropped, "no_content_id");
      continue;
    }
    const title = text(c.title, 500);
    if (!title) {
      bump(dropped, "no_title");
      continue;
    }
    // `displayPrice` genelde kosulsuz fiyattir. `mallDiscountAsCheckoutDiscount` ise o deger
    // "Sepette" fiyatidir ve satis fiyati `oldPrice`'tir.
    const shown = n11Money(c.displayPrice);
    const old = n11Money(c.oldPrice);
    const checkout = c.mallDiscountAsCheckoutDiscount === true;
    const priceMinor = checkout
      ? old != null && shown != null && old > shown
        ? old
        : null
      : shown;
    if (priceMinor == null) {
      bump(dropped, "price_unverified");
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    const instant = n11Money(c.instantDiscountPrice);
    const basket = checkout
      ? instant != null && shown != null && instant < shown
        ? instant
        : shown
      : instant;
    const images = imagesOf(Array.isArray(c.imagePathList) ? c.imagePathList : []);
    items.push({
      externalId: id,
      title,
      url,
      priceMinor,
      listPriceMinor: old != null && old > priceMinor ? old : null,
      basketPriceMinor: basket != null && basket < priceMinor ? basket : null,
      currency: "TRY",
      imageUrl: images[0] ?? null,
      imageUrls: images,
      brand: text(c.brand, 200),
      gtin: null,
      categoryRaw: text(c.categoryName, 500),
      attributes: null,
      sellerExternalId: digits(c.sellerId),
      sellerName: text(c.sellerNickName, 300),
      groupExternalId: null,
      variantExternalId: digits(c.skuId),
      variantLabel: null,
      sourcePage: "listing_page",
      sourceObservedAt: input.observedAt,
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
    rawCount: results.length,
    structureFound: true,
    dropped,
  };
}

export function extractN11Page(input: N11Inputs): ExtractedPage {
  const productUrl = canonicalN11ProductUrl(input.url);
  const listing = isN11ListingPath(input.url);
  const model = productUrl || listing ? modelOf(input.scriptTexts) : null;
  const product = obj(model?.product);
  if (productUrl && product) return productPage(input, product);
  if (listing && Array.isArray(model?.searchResults))
    return listingPage(input, model.searchResults);
  // Urun adresinde veri yoksa ya da model hic yoksa engel/yapi degisimi (kosu durur); modeli olan
  // ama liste olmayan sayfa toplama birimi degildir.
  const kind = productUrl ? "product_page" : listing && !model ? "listing_page" : "unknown";
  return {
    kind,
    unitKey: productUrl ? idOf(productUrl) : listing,
    items: [],
    rawCount: 0,
    structureFound: false,
    dropped: {},
  };
}
