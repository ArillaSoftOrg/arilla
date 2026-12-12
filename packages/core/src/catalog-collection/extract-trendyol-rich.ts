/**
 * Trendyol zengin urun bilgisi (karar 0286). Tarayiciya paketlenir; ag istegi YOKTUR.
 *
 * `product` nesnesinin yalnizca IZINLI alt kumesi cikarilir; tum JSON saklanmaz. Satici/magaza
 * bilgisi, diger teklifler, stok, yorumlar ve kisisel veriler hic okunmaz (karar 0118/0232).
 * Her alanin kaynak yolu `RICH_SOURCE_PATHS`'tadir (veri kokeni).
 *
 * Kurallar:
 *  - `productCode` MPN DEGILDIR; `barcodeRaw` GTIN DEGILDIR (yalniz GS1 kontrolu gecerse `gtin`).
 *  - `categoryIdPath` Trendyol entegrasyon agaciyla (`external_category`) eslesir; `webCategoryPath`
 *    sitenin gezinti kategorisidir ve o agacta YOKTUR (karar 0286 olcumu).
 *  - Ozellik satiri satici beyanidir: baslikla celisebilir; yalniz saklanir.
 *  - Aciklama yalniz saticinin metnidir (DOM `.content-description-content`); JSON-LD/meta aciklamasi
 *    sabit sablondur, Trendyol SEO metni saticiya ait degildir: ikisi de ALINMAZ.
 */
import { isRecord } from "./parse-helpers.ts";

export const TRENDYOL_RICH_VERSION = 1;

export const MAX_RICH_ATTRIBUTES = 80;
export const MAX_RICH_VARIANTS = 60;
export const MAX_RICH_DESCRIPTION = 8000;
const MAX_TEXT = 200;

/** Veri kokeni: alan -> `product` altindaki kaynak yolu (belgeleme ve testler icin). */
export const RICH_SOURCE_PATHS = {
  productCode: "product.productCode",
  groupExternalId: "product.productGroupId",
  brandId: "product.brand.id",
  webBrandId: "product.webBrand.id",
  webBrandUrl: "product.webBrand.url",
  categoryId: "product.category.id",
  categoryIdPath: "product.categoryTree[].id (parent zinciri)",
  webCategoryPath: "product.webCategoryTree[]",
  hasHtmlContent: "product.hasHtmlContent",
  gender: "product.gender",
  webGender: "product.webGender",
  slicing: "product.slicingAttributes",
  attributes: "product.attributes[]",
  variants: "product.variants[]",
  description: "DOM .content-description-content (Urun Aciklamasi sekmesi)",
} as const;

export interface TrendyolRichAttribute {
  keyId: number;
  keyName: string;
  valueId: number | null;
  valueName: string;
  /** Trendyol tip kimligi (0 = tipsiz); kavram ipucudur, tek basina essiz degildir. */
  typeId: number | null;
  type: string | null;
  /** Sayfadaki "One Cikan Ozellikler" bolumunde gosterilir. */
  starred: boolean;
  /** Liste sayfasi filtresi olabilir (sayfada gorunmez; anlam dogrulanmadi). */
  searchable: boolean;
}

export interface TrendyolRichVariant {
  itemNumber: string;
  label: string | null;
  /** Kaynagin verdigi ham barkod; GTIN oldugu varsayilmaz. */
  barcodeRaw: string | null;
  /** Yalniz GS1 kontrol basamagi dogruysa. */
  gtin: string | null;
}

/**
 * Trendyol `gender` / `webGender` (karar 0289). HAM deger saklanir; anlam yorumu siniflandirmada
 * (`classify/source_id.py audience`). Gozlem: `gender.name` Kadin | Erkek | Unisex, cinsiyetsiz
 * urunde BOS (`{id: 1, name: ""}`; kimlik tek basina guvenilmez); `webGender` yalniz bazi urunlerde
 * vardir, "Cocuk" yas grubunu belirtir (kiz/erkek cocukta `gender` Kadin/Erkek kalir).
 */
export interface TrendyolGender {
  id: number | null;
  name: string;
}

export interface TrendyolWebCategoryNode {
  id: number;
  name: string;
  level: number;
}

export interface TrendyolRich {
  version: typeof TRENDYOL_RICH_VERSION;
  productCode: string | null;
  groupExternalId: string | null;
  brandId: number | null;
  webBrandId: number | null;
  webBrandUrl: string | null;
  categoryId: number | null;
  categoryIdPath: number[];
  categoryNamePath: string[];
  webCategoryPath: TrendyolWebCategoryNode[];
  hasHtmlContent: boolean | null;
  /** Yok = alan kaynakta yok; `name: ""` = kaynak bos verdi (cinsiyetsiz urun). */
  gender?: TrendyolGender | null;
  webGender?: TrendyolGender | null;
  slicing: Record<string, string> | null;
  attributes: TrendyolRichAttribute[];
  variants: TrendyolRichVariant[];
  /** Saticinin aciklamasi (duz metin); yoksa null. */
  descriptionText: string | null;
}

/** GS1 kontrol basamagi (GTIN-8/12/13/14); `admin/catalog-quality.ts` `isValidGtin` ile ayni. */
export function trendyolGtin(v: unknown): string | null {
  const code = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
  if (!/^[0-9]+$/.test(code) || ![8, 12, 13, 14].includes(code.length) || /^0+$/.test(code)) {
    return null;
  }
  const digits = [...code].map(Number);
  const check = digits[digits.length - 1];
  const body = digits.slice(0, -1).reverse();
  const total = body.reduce((sum, d, i) => sum + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (total % 10)) % 10 === check ? code : null;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (isRecord(v) ? v : null);

const text = (v: unknown, max = MAX_TEXT): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;

const int = (v: unknown): number | null =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;

const digitsText = (v: unknown, max = 20): string | null =>
  (typeof v === "number" || typeof v === "string") &&
  new RegExp(`^[0-9]{1,${max}}$`).test(String(v))
    ? String(v)
    : null;

const parseMaybeJson = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

/** `categoryTree` [{id,name,parent?}] -> kokten yaprağa sirali kimlik/ad zinciri. */
export function categoryChain(raw: unknown): { ids: number[]; names: string[] } {
  const parsed = parseMaybeJson(raw);
  if (!Array.isArray(parsed)) return { ids: [], names: [] };
  const nodes = parsed
    .map(obj)
    .filter((n): n is Json => n != null)
    .map((n) => ({ id: int(n.id), name: text(n.name, 120), parent: int(n.parent) }))
    .filter(
      (n): n is { id: number; name: string; parent: number | null } =>
        n.id != null && n.name != null,
    );
  if (nodes.length === 0) return { ids: [], names: [] };
  const byParent = new Map<number | null, typeof nodes>();
  for (const n of nodes) byParent.set(n.parent, [...(byParent.get(n.parent) ?? []), n]);
  const chain: typeof nodes = [];
  let cursor: number | null = null;
  const seen = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const next: (typeof nodes)[number] | undefined = byParent.get(cursor)?.[0];
    if (!next || seen.has(next.id)) break;
    seen.add(next.id);
    chain.push(next);
    cursor = next.id;
  }
  // Ebeveyn bagi okunamazsa dizi sirasi kullanilir (uydurma yok).
  const used = chain.length === nodes.length ? chain : nodes;
  return { ids: used.map((n) => n.id), names: used.map((n) => n.name) };
}

function genderOf(raw: unknown): TrendyolGender | null {
  const o = obj(raw);
  if (!o || typeof o.name !== "string") return null;
  return { id: int(o.id), name: o.name.trim().slice(0, 40) };
}

function webCategory(raw: unknown): TrendyolWebCategoryNode[] {
  const parsed = parseMaybeJson(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map(obj)
    .filter((n): n is Json => n != null)
    .map((n) => ({ id: int(n.id), name: text(n.name, 120), level: int(n.level) }))
    .filter((n): n is TrendyolWebCategoryNode => n.id != null && n.name != null && n.level != null)
    .sort((a, b) => a.level - b.level)
    .slice(0, 8);
}

export function richAttributes(raw: unknown): TrendyolRichAttribute[] {
  if (!Array.isArray(raw)) return [];
  const out: TrendyolRichAttribute[] = [];
  for (const entry of raw) {
    const e = obj(entry);
    const key = obj(e?.key);
    const value = obj(e?.value);
    const keyId = int(key?.id);
    const keyName = text(key?.name, 80);
    const valueName = text(value?.name);
    if (!e || keyId == null || !keyName || !valueName) continue;
    out.push({
      keyId,
      keyName,
      valueId: int(value?.id),
      valueName,
      typeId: int(e.typeId),
      type: text(e.type, 80),
      starred: e.isStarred === true,
      searchable: e.searchable === true,
    });
    if (out.length >= MAX_RICH_ATTRIBUTES) break;
  }
  return out;
}

export function richVariants(raw: unknown): TrendyolRichVariant[] {
  if (!Array.isArray(raw)) return [];
  const out: TrendyolRichVariant[] = [];
  for (const entry of raw) {
    const v = obj(entry);
    const itemNumber = digitsText(v?.itemNumber);
    if (!v || !itemNumber) continue;
    const barcode = typeof v.barcode === "string" ? v.barcode.trim() : "";
    out.push({
      itemNumber,
      label: text(v.value, 100),
      barcodeRaw: /^[0-9]{6,32}$/.test(barcode) ? barcode : null,
      gtin: trendyolGtin(barcode),
    });
    if (out.length >= MAX_RICH_VARIANTS) break;
  }
  return out;
}

function slicing(raw: unknown): Record<string, string> | null {
  const o = obj(raw);
  if (!o) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(o).slice(0, 10)) {
    const key = text(k, 80);
    const value = text(v, 120);
    if (key && value) out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : null;
}

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&nbsp;": " ",
};

/** Satici HTML'i -> duz metin (etiket, sifir genislikli karakter ve fazla bosluk atilir). */
export function descriptionToText(html: string | null | undefined): string | null {
  if (typeof html !== "string" || html === "") return null;
  const plain = html
    .slice(0, 120_000)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6])\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTITIES[m] ?? " ")
    .replace(/[​-‍﻿]/g, "")
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_RICH_DESCRIPTION);
  return plain.length >= 20 ? plain : null;
}

/** `product` nesnesinden izinli alt kume. `descriptionHtml`: DOM'dan okunan satici aciklamasi. */
export function extractTrendyolRich(product: Json, descriptionHtml: string | null): TrendyolRich {
  const chain = categoryChain(product.categoryTree);
  const categoryId = int(obj(product.category)?.id) ?? chain.ids[chain.ids.length - 1] ?? null;
  return {
    version: TRENDYOL_RICH_VERSION,
    productCode: text(product.productCode, 100),
    groupExternalId: digitsText(product.productGroupId),
    brandId: int(obj(product.brand)?.id),
    webBrandId: int(obj(product.webBrand)?.id),
    webBrandUrl: text(obj(product.webBrand)?.url, 200),
    categoryId,
    categoryIdPath: chain.ids,
    categoryNamePath: chain.names,
    webCategoryPath: webCategory(product.webCategoryTree),
    hasHtmlContent: typeof product.hasHtmlContent === "boolean" ? product.hasHtmlContent : null,
    gender: genderOf(product.gender),
    webGender: genderOf(product.webGender),
    slicing: slicing(product.slicingAttributes),
    attributes: richAttributes(product.attributes),
    variants: richVariants(product.variants),
    descriptionText: descriptionToText(descriptionHtml),
  };
}

const MAX_RICH_JSON = 48_000;

const strOrNull = (v: unknown, max: number): string | null =>
  v == null ? null : typeof v === "string" && v.length <= max ? v : "invalid";

/**
 * Sunucu tarafi: istemciden gelen `rich` nesnesini YENIDEN dogrular (eklentiye guvenilmez). Bicim
 * ya da sinir hatasi varsa null doner; cagiran kaydi reddetmez, yalniz zengin bilgiyi atar.
 */
export function parseTrendyolRich(raw: unknown): TrendyolRich | null {
  if (!isRecord(raw) || raw.version !== TRENDYOL_RICH_VERSION) return null;
  try {
    if (JSON.stringify(raw).length > MAX_RICH_JSON) return null;
  } catch {
    return null;
  }
  const attrs = Array.isArray(raw.attributes) ? raw.attributes : null;
  const vars = Array.isArray(raw.variants) ? raw.variants : null;
  if (!attrs || !vars || attrs.length > MAX_RICH_ATTRIBUTES || vars.length > MAX_RICH_VARIANTS) {
    return null;
  }
  const attributes: TrendyolRichAttribute[] = [];
  for (const a of attrs) {
    if (!isRecord(a)) return null;
    const keyId = int(a.keyId);
    const keyName = text(a.keyName, 80);
    const valueName = text(a.valueName);
    if (keyId == null || !keyName || !valueName) return null;
    attributes.push({
      keyId,
      keyName,
      valueId: a.valueId == null ? null : int(a.valueId),
      valueName,
      typeId: a.typeId == null ? null : int(a.typeId),
      type: text(a.type, 80),
      starred: a.starred === true,
      searchable: a.searchable === true,
    });
  }
  const variants: TrendyolRichVariant[] = [];
  for (const v of vars) {
    if (!isRecord(v)) return null;
    const itemNumber = digitsText(v.itemNumber);
    if (!itemNumber) return null;
    const barcodeRaw = typeof v.barcodeRaw === "string" ? v.barcodeRaw : null;
    if (barcodeRaw != null && !/^[0-9]{6,32}$/.test(barcodeRaw)) return null;
    // GTIN istemciden alinmaz: sunucu kontrol basamagini kendisi yeniden hesaplar.
    variants.push({
      itemNumber,
      label: text(v.label, 100),
      barcodeRaw,
      gtin: barcodeRaw ? trendyolGtin(barcodeRaw) : null,
    });
  }
  const idList = (value: unknown, max: number): number[] | null => {
    if (!Array.isArray(value) || value.length > max) return null;
    const out = value.map(int);
    return out.every((n): n is number => n != null) ? (out as number[]) : null;
  };
  const ids = idList(raw.categoryIdPath, 12);
  const names = Array.isArray(raw.categoryNamePath)
    ? raw.categoryNamePath.map((n) => text(n, 120))
    : null;
  const web = Array.isArray(raw.webCategoryPath) ? raw.webCategoryPath : null;
  if (
    !ids ||
    !names ||
    names.length > 12 ||
    names.some((n) => n == null) ||
    !web ||
    web.length > 8
  ) {
    return null;
  }
  const webCategoryPath: TrendyolWebCategoryNode[] = [];
  for (const n of web) {
    if (!isRecord(n)) return null;
    const id = int(n.id);
    const name = text(n.name, 120);
    const level = int(n.level);
    if (id == null || !name || level == null) return null;
    webCategoryPath.push({ id, name, level });
  }
  const sl = raw.slicing == null ? null : slicing(raw.slicing);
  const description = strOrNull(raw.descriptionText, MAX_RICH_DESCRIPTION);
  const productCode = strOrNull(raw.productCode, 100);
  const webBrandUrl = strOrNull(raw.webBrandUrl, 200);
  if (description === "invalid" || productCode === "invalid" || webBrandUrl === "invalid") {
    return null;
  }
  const group = raw.groupExternalId == null ? null : digitsText(raw.groupExternalId);
  return {
    version: TRENDYOL_RICH_VERSION,
    productCode,
    groupExternalId: group,
    brandId: raw.brandId == null ? null : int(raw.brandId),
    webBrandId: raw.webBrandId == null ? null : int(raw.webBrandId),
    webBrandUrl,
    categoryId: raw.categoryId == null ? null : int(raw.categoryId),
    categoryIdPath: ids,
    categoryNamePath: names as string[],
    webCategoryPath,
    hasHtmlContent: typeof raw.hasHtmlContent === "boolean" ? raw.hasHtmlContent : null,
    gender: genderOf(raw.gender),
    webGender: genderOf(raw.webGender),
    slicing: sl,
    attributes,
    variants,
    descriptionText: description,
  };
}
