/**
 * Toplama sablonlari (karar 0229, 0230): zamanlanmis toplama icin yoneticinin tanimladigi
 * adlandirilmis listeler. Trendyol sablonu adres listesi (0229), Hepsiburada sablonu arama sorgusu
 * listesidir (0230, migration 0125); tur kaynak kaydindan (`sources.ts`) gelir. Kota, aralik ve istek butcesi
 * kaynak politikasindan (`collection_source`) gelir ve sablonla gevsetilemez. Sunucu kaynaga
 * istek ATMAZ: adresleri yoneticinin tarayicisindaki zamanlayici acar (0221 §B).
 *
 * Saf kisim (`normalizeTemplateUrls`, `normalizeTemplateQueries`, `expandTemplateUrls`) veritabanina
 * dokunmaz ve testlidir.
 */
import { collectionTemplate, type Database } from "@arilla/db";
import { asc, eq } from "drizzle-orm";
import { recordAdminEvent } from "../admin/audit.ts";
import { type AdminActor, assertCapability } from "../admin/capabilities.ts";
import { adapterForUrl, isCollectibleUrl, type SiteAdapter, siteAdapter } from "./site-adapter.ts";
import { COLLECTION_SOURCES, collectionSourceDef, type TemplateKind } from "./sources.ts";

/** Sablon tanimlanabilen kaynaklar: kayittaki tum kaynaklar (karar 0230; tur kayittan). */
export const TEMPLATE_SOURCES: readonly string[] = COLLECTION_SOURCES.map((s) => s.id);
export const MAX_TEMPLATE_NAME = 80;
export const MAX_TEMPLATE_PAGES = 10;
/** `schedule.ts` MAX_SCHEDULED_URLS ile ayni (test esitligi korur; dongusel import yok). */
export const MAX_TEMPLATE_EXPANDED_URLS = 500;
/** HB sorgu sablonu: sorgu sayisi ve uzunlugu (zamanlanmis kosu siniri ve elle kosuyla ayni). */
export const MAX_TEMPLATE_QUERIES = 5000;
export const MAX_TEMPLATE_QUERY_LENGTH = 200;
const MAX_LINE = 300;
const MAX_PI = 50;

export class TemplateError extends Error {
  readonly code:
    | "forbidden_source"
    | "bad_name"
    | "no_urls"
    | "invalid_urls"
    | "too_many_urls"
    | "no_queries"
    | "invalid_queries"
    | "too_many_queries"
    | "bad_pages"
    | "duplicate_name"
    | "not_found";
  readonly issues: TemplateIssue[];
  constructor(code: TemplateError["code"], message: string, issues: TemplateIssue[] = []) {
    super(message);
    this.name = "TemplateError";
    this.code = code;
    this.issues = issues;
  }
}

export interface TemplateIssue {
  line: number;
  text: string;
  reason:
    | "not_trendyol"
    | "not_collectible"
    | "search_unsupported"
    | "too_long"
    | "bad_page"
    | "query_too_long"
    | "query_is_url";
}

export const TEMPLATE_ISSUE_TEXT: Readonly<Record<TemplateIssue["reason"], string>> = {
  not_trendyol: "Trendyol adresi değil (https://www.trendyol.com/… olmalı).",
  not_collectible:
    "Toplanabilir bir ürün ya da liste adresi değil (liste: tek parçalı …-x-… yolu).",
  search_unsupported:
    "Arama sayfaları (/sr) desteklenmiyor; kategori ya da marka liste adresi kullanın.",
  too_long: "Satır çok uzun.",
  bad_page: "Sayfa numarası (pi) 2 ile 50 arasında bir sayı olmalı.",
  query_too_long: `Sorgu en fazla ${MAX_TEMPLATE_QUERY_LENGTH} karakter olabilir.`,
  query_is_url: "Satır başına bir arama sorgusu yazın; adres değil.",
};

export interface NormalizedUrls {
  urls: string[];
  issues: TemplateIssue[];
}

function normalizeLine(
  value: string,
  site: SiteAdapter,
): { url: string } | { reason: TemplateIssue["reason"] } {
  if (value.length > MAX_LINE) return { reason: "too_long" };
  let u: URL;
  try {
    u = new URL(value, site.origin);
  } catch {
    return { reason: "not_trendyol" };
  }
  if (u.origin !== site.origin) return { reason: "not_trendyol" };
  if (site.searchPaths.includes(u.pathname)) return { reason: "search_unsupported" };
  const base = `${site.origin}${u.pathname}`;
  if (!isCollectibleUrl(base)) return { reason: "not_collectible" };
  const piRaw = u.searchParams.get(site.pageParam);
  if (piRaw !== null && site.listingPath(base)) {
    const pi = Number(piRaw);
    if (!/^[0-9]{1,3}$/.test(piRaw) || pi < 1 || pi > MAX_PI) return { reason: "bad_page" };
    if (pi >= 2) return { url: `${base}?${site.pageParam}=${pi}` };
  }
  return { url: base };
}

/**
 * Kullanicinin yapistirdigi metni temiz adres listesine cevirir: satir basina bir adres, bos satir
 * ve `#` ile baslayan satirlar atlanir, `/yol` goreli yazilabilir. Yalniz `pi` sorgu parametresi
 * korunur (2..50); baska sorgu/parca (arama terimi, izleme) ATILIR. Tekrarlar tekillesir.
 */
export function normalizeTemplateUrls(text: string, source = "trendyol"): NormalizedUrls {
  const site = siteAdapter(source);
  if (!site) throw new TemplateError("forbidden_source", "Bu kaynak için adres şablonu yok.");
  const urls: string[] = [];
  const issues: TemplateIssue[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);
  for (const [i, raw] of lines.entries()) {
    const value = raw.trim();
    if (!value || value.startsWith("#")) continue;
    const result = normalizeLine(value, site);
    if ("reason" in result) {
      issues.push({ line: i + 1, text: value.slice(0, 80), reason: result.reason });
      continue;
    }
    if (seen.has(result.url)) continue;
    seen.add(result.url);
    urls.push(result.url);
  }
  return { urls, issues };
}

export interface NormalizedQueries {
  queries: string[];
  issues: TemplateIssue[];
}

/**
 * Karar 0230: HB sorgu sablonu metni -> sorgu listesi. Satir basina bir sorgu; bos satir ve `#` ile
 * * baslayan satirlar atlanir; ic bosluklar teke iner; tekrarlar (buyuk/kucuk harf ve ı/i farki gozetmeden) tekillesir,
 * ilk yazim korunur. Adres gibi gorunen satir ve `MAX_TEMPLATE_QUERY_LENGTH` ustu satir hatadir.
 */
export function normalizeTemplateQueries(text: string): NormalizedQueries {
  const queries: string[] = [];
  const issues: TemplateIssue[] = [];
  const seen = new Set<string>();
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const value = raw.trim().replace(/\s+/g, " ");
    if (!value || value.startsWith("#")) continue;
    if (value.length > MAX_TEMPLATE_QUERY_LENGTH) {
      issues.push({ line: i + 1, text: value.slice(0, 80), reason: "query_too_long" });
      continue;
    }
    if (/^(?:https?:\/\/|www\.)/i.test(value)) {
      issues.push({ line: i + 1, text: value.slice(0, 80), reason: "query_is_url" });
      continue;
    }
    // I/ı ve İ/i ayni anahtara duser ("IPHONE" = "iphone"; Turkce kucuk harf I -> ı yapar).
    const key = value.toLocaleLowerCase("tr-TR").replace(/ı/g, "i");
    if (seen.has(key)) continue;
    seen.add(key);
    queries.push(value);
  }
  return { queries, issues };
}

/** Genisletilmeyen adres: urun sayfasi ya da sayfa numarasi zaten belirtilmis. */
function isSinglePage(site: SiteAdapter, url: string): boolean {
  return site.canonicalProductUrl(url) != null || url.includes(`?${site.pageParam}=`);
}

/**
 * Zamanlayicinin acacagi adresler: sayfa numarasi belirtilmemis liste adresi 1..N sayfaya
 * genisler (`?pi=2`, `?pi=3`...); urun adresleri ve `pi`'li adresler oldugu gibi kalir. Tekrarsiz,
 * en cok `MAX_TEMPLATE_EXPANDED_URLS`.
 */
export function expandTemplateUrls(urls: readonly string[], pagesPerList: number): string[] {
  const pages = Math.min(Math.max(Math.trunc(pagesPerList) || 1, 1), MAX_TEMPLATE_PAGES);
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (u: string) => {
    if (!seen.has(u) && out.length < MAX_TEMPLATE_EXPANDED_URLS) {
      seen.add(u);
      out.push(u);
    }
  };
  for (const url of urls) {
    const site = adapterForUrl(url);
    if (!site || isSinglePage(site, url) || !site.listingPath(url)) {
      push(url);
      continue;
    }
    push(url);
    for (let p = 2; p <= pages; p++) push(`${url}?${site.pageParam}=${p}`);
  }
  return out;
}

export interface TemplateInput {
  source: string;
  name: string;
  /** Satir basina bir oge: kaynagin sablon turune gore adres ya da arama sorgusu (0230). */
  itemsText?: string;
  /** @deprecated `itemsText` kullanin (0229 adi; geriye uyum). */
  urlsText?: string;
  pagesPerList: number;
  enabled: boolean;
}

export interface TemplateView {
  id: number;
  source: string;
  name: string;
  kind: TemplateKind;
  urls: string[];
  /** Karar 0230: HB arama sorgulari (adres sablonunda bos). */
  queries: string[];
  pagesPerList: number;
  enabled: boolean;
  lastRunAt: Date | null;
  updatedAt: Date;
  /** Adres sablonu: genisletme sonrasi acilacak adres sayisi. Sorgu sablonu: sorgu sayisi. */
  expandedCount: number;
}

function toView(r: typeof collectionTemplate.$inferSelect): TemplateView {
  const kind: TemplateKind = r.queries.length > 0 ? "queries" : "urls";
  return {
    id: r.id,
    source: r.source,
    name: r.name,
    kind,
    urls: r.urls,
    queries: r.queries,
    pagesPerList: r.pagesPerList,
    enabled: r.enabled,
    lastRunAt: r.lastRunAt,
    updatedAt: r.updatedAt,
    expandedCount:
      kind === "queries" ? r.queries.length : expandTemplateUrls(r.urls, r.pagesPerList).length,
  };
}

/** Denetim kaydi: yalniz SAYILAR (adres/sorgu listesi denetime girmez, 0229). */
function itemCounts(r: typeof collectionTemplate.$inferSelect): { urls: number; queries: number } {
  return { urls: r.urls.length, queries: r.queries.length };
}

interface ValidTemplate {
  name: string;
  urls: string[];
  queries: string[];
  pages: number;
}

function validate(input: TemplateInput): ValidTemplate {
  const def = collectionSourceDef(input.source);
  if (!def) {
    throw new TemplateError("forbidden_source", "Bu kaynak için şablon tanımlanamaz.");
  }
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > MAX_TEMPLATE_NAME) {
    throw new TemplateError("bad_name", `Ad 1–${MAX_TEMPLATE_NAME} karakter olmalı.`);
  }
  if (
    !Number.isInteger(input.pagesPerList) ||
    input.pagesPerList < 1 ||
    input.pagesPerList > MAX_TEMPLATE_PAGES
  ) {
    throw new TemplateError("bad_pages", `Sayfa sayısı 1–${MAX_TEMPLATE_PAGES} olmalı.`);
  }
  const text = input.itemsText ?? input.urlsText ?? "";
  if (def.templateKind === "queries") {
    const { queries, issues } = normalizeTemplateQueries(text);
    if (issues.length > 0) {
      throw new TemplateError("invalid_queries", `${issues.length} satır geçersiz.`, issues);
    }
    if (queries.length === 0) throw new TemplateError("no_queries", "En az bir sorgu gerekli.");
    if (queries.length > MAX_TEMPLATE_QUERIES) {
      throw new TemplateError(
        "too_many_queries",
        `En fazla ${MAX_TEMPLATE_QUERIES} sorgu olabilir (şu an ${queries.length}).`,
      );
    }
    return { name, urls: [], queries, pages: input.pagesPerList };
  }
  const { urls, issues } = normalizeTemplateUrls(text, input.source);
  if (issues.length > 0) {
    throw new TemplateError("invalid_urls", `${issues.length} satır geçersiz.`, issues);
  }
  if (urls.length === 0) throw new TemplateError("no_urls", "En az bir adres gerekli.");
  const wanted = urls.reduce((n, u) => {
    const site = adapterForUrl(u);
    return n + (site && isSinglePage(site, u) ? 1 : input.pagesPerList);
  }, 0);
  if (wanted > MAX_TEMPLATE_EXPANDED_URLS) {
    throw new TemplateError(
      "too_many_urls",
      `Sayfalar açıldığında en fazla ${MAX_TEMPLATE_EXPANDED_URLS} adres olabilir (şu an ${wanted}).`,
    );
  }
  return { name, urls, queries: [], pages: input.pagesPerList };
}

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

export async function listCollectionTemplates(
  db: Database,
  actor: AdminActor,
  source: string,
): Promise<TemplateView[]> {
  assertCapability(actor, "catalog.write");
  const rows = await db
    .select()
    .from(collectionTemplate)
    .where(eq(collectionTemplate.source, source))
    .orderBy(asc(collectionTemplate.name));
  return rows.map(toView);
}

/** Yeni sablon (`id` yok) ya da var olani gunceller. Her degisiklik ayni islemde denetlenir. */
export async function saveCollectionTemplate(
  db: Database,
  actor: AdminActor,
  input: TemplateInput & { id?: number },
): Promise<TemplateView> {
  assertCapability(actor, "catalog.write");
  const v = validate(input);
  try {
    return await db.transaction(async (tx) => {
      const now = new Date();
      const values = {
        source: input.source,
        name: v.name,
        urls: v.urls,
        queries: v.queries,
        pagesPerList: v.pages,
        enabled: input.enabled,
        updatedBy: actor.userId,
        updatedAt: now,
      };
      let row: typeof collectionTemplate.$inferSelect | undefined;
      if (input.id === undefined) {
        [row] = await tx.insert(collectionTemplate).values(values).returning();
      } else {
        [row] = await tx
          .update(collectionTemplate)
          .set(values)
          .where(eq(collectionTemplate.id, input.id))
          .returning();
      }
      if (!row) throw new TemplateError("not_found", "Şablon bulunamadı.");
      await recordAdminEvent(tx, {
        actor,
        action: "catalog_collection.template_save",
        targetType: "collection_template",
        targetId: row.id,
        before: null,
        after: {
          source: row.source,
          name: row.name,
          ...itemCounts(row),
          pagesPerList: row.pagesPerList,
          enabled: row.enabled,
        },
      });
      return toView(row);
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new TemplateError("duplicate_name", "Bu adla bir şablon zaten var.");
    }
    throw error;
  }
}

export async function setCollectionTemplateEnabled(
  db: Database,
  actor: AdminActor,
  id: number,
  enabled: boolean,
): Promise<void> {
  assertCapability(actor, "catalog.write");
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(collectionTemplate)
      .set({ enabled, updatedBy: actor.userId, updatedAt: new Date() })
      .where(eq(collectionTemplate.id, id))
      .returning();
    if (!row) throw new TemplateError("not_found", "Şablon bulunamadı.");
    await recordAdminEvent(tx, {
      actor,
      action: "catalog_collection.template_save",
      targetType: "collection_template",
      targetId: row.id,
      before: null,
      after: { source: row.source, name: row.name, enabled: row.enabled },
    });
  });
}

export async function deleteCollectionTemplate(
  db: Database,
  actor: AdminActor,
  id: number,
): Promise<void> {
  assertCapability(actor, "catalog.write");
  await db.transaction(async (tx) => {
    const [row] = await tx
      .delete(collectionTemplate)
      .where(eq(collectionTemplate.id, id))
      .returning();
    if (!row) throw new TemplateError("not_found", "Şablon bulunamadı.");
    await recordAdminEvent(tx, {
      actor,
      action: "catalog_collection.template_delete",
      targetType: "collection_template",
      targetId: row.id,
      before: { source: row.source, name: row.name, ...itemCounts(row) },
      after: null,
    });
  });
}
