/**
 * Toplama sablonlari (karar 0229): zamanlanmis Trendyol toplamasi icin yoneticinin tanimladigi
 * adlandirilmis adres listeleri. Sablon YALNIZ adres listesidir; kota, aralik ve istek butcesi
 * kaynak politikasindan (`collection_source`) gelir ve sablonla gevsetilemez. Sunucu kaynaga
 * istek ATMAZ: adresleri yoneticinin tarayicisindaki zamanlayici acar (0221 §B).
 *
 * Saf kisim (`normalizeTemplateUrls`, `expandTemplateUrls`) veritabanina dokunmaz ve testlidir.
 */
import { collectionTemplate, type Database } from "@arilla/db";
import { asc, eq } from "drizzle-orm";
import { recordAdminEvent } from "../admin/audit.ts";
import { type AdminActor, assertCapability } from "../admin/capabilities.ts";
import { canonicalTrendyolProductUrl, isTrendyolListingPath } from "./extract-trendyol.ts";
import { isCollectibleTrendyolUrl } from "./trendyol-relay.ts";

const TRENDYOL_ORIGIN = "https://www.trendyol.com";
/** Sablon yalniz bu kaynaklar icin tanimlanabilir (Hepsiburada sorgu tabanlidir, 0220). */
export const TEMPLATE_SOURCES = ["trendyol"] as const;
export const MAX_TEMPLATE_NAME = 80;
export const MAX_TEMPLATE_PAGES = 10;
/** `schedule.ts` MAX_SCHEDULED_URLS ile ayni (test esitligi korur; dongusel import yok). */
export const MAX_TEMPLATE_EXPANDED_URLS = 500;
const MAX_LINE = 300;
const MAX_PI = 50;

export class TemplateError extends Error {
  readonly code:
    | "forbidden_source"
    | "bad_name"
    | "no_urls"
    | "invalid_urls"
    | "too_many_urls"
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
  reason: "not_trendyol" | "not_collectible" | "search_unsupported" | "too_long" | "bad_page";
}

export const TEMPLATE_ISSUE_TEXT: Readonly<Record<TemplateIssue["reason"], string>> = {
  not_trendyol: "Trendyol adresi değil (https://www.trendyol.com/… olmalı).",
  not_collectible:
    "Toplanabilir bir ürün ya da liste adresi değil (liste: tek parçalı …-x-… yolu).",
  search_unsupported:
    "Arama sayfaları (/sr) desteklenmiyor; kategori ya da marka liste adresi kullanın.",
  too_long: "Satır çok uzun.",
  bad_page: "Sayfa numarası (pi) 2 ile 50 arasında bir sayı olmalı.",
};

export interface NormalizedUrls {
  urls: string[];
  issues: TemplateIssue[];
}

function normalizeLine(value: string): { url: string } | { reason: TemplateIssue["reason"] } {
  if (value.length > MAX_LINE) return { reason: "too_long" };
  let u: URL;
  try {
    u = new URL(value, TRENDYOL_ORIGIN);
  } catch {
    return { reason: "not_trendyol" };
  }
  if (u.origin !== TRENDYOL_ORIGIN) return { reason: "not_trendyol" };
  if (u.pathname === "/sr") return { reason: "search_unsupported" };
  const base = `${TRENDYOL_ORIGIN}${u.pathname}`;
  if (!isCollectibleTrendyolUrl(base)) return { reason: "not_collectible" };
  const piRaw = u.searchParams.get("pi");
  if (piRaw !== null && isTrendyolListingPath(base)) {
    const pi = Number(piRaw);
    if (!/^[0-9]{1,3}$/.test(piRaw) || pi < 1 || pi > MAX_PI) return { reason: "bad_page" };
    if (pi >= 2) return { url: `${base}?pi=${pi}` };
  }
  return { url: base };
}

/**
 * Kullanicinin yapistirdigi metni temiz adres listesine cevirir: satir basina bir adres, bos satir
 * ve `#` ile baslayan satirlar atlanir, `/yol` goreli yazilabilir. Yalniz `pi` sorgu parametresi
 * korunur (2..50); baska sorgu/parca (arama terimi, izleme) ATILIR. Tekrarlar tekillesir.
 */
export function normalizeTemplateUrls(text: string): NormalizedUrls {
  const urls: string[] = [];
  const issues: TemplateIssue[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);
  for (const [i, raw] of lines.entries()) {
    const value = raw.trim();
    if (!value || value.startsWith("#")) continue;
    const result = normalizeLine(value);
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
    const hasPi = url.includes("?pi=");
    if (canonicalTrendyolProductUrl(url) != null || hasPi || !isTrendyolListingPath(url)) {
      push(url);
      continue;
    }
    push(url);
    for (let p = 2; p <= pages; p++) push(`${url}?pi=${p}`);
  }
  return out;
}

export interface TemplateInput {
  source: string;
  name: string;
  urlsText: string;
  pagesPerList: number;
  enabled: boolean;
}

export interface TemplateView {
  id: number;
  source: string;
  name: string;
  urls: string[];
  pagesPerList: number;
  enabled: boolean;
  lastRunAt: Date | null;
  updatedAt: Date;
  /** Genisletme sonrasi zamanlayicinin acacagi adres sayisi. */
  expandedCount: number;
}

function toView(r: typeof collectionTemplate.$inferSelect): TemplateView {
  return {
    id: r.id,
    source: r.source,
    name: r.name,
    urls: r.urls,
    pagesPerList: r.pagesPerList,
    enabled: r.enabled,
    lastRunAt: r.lastRunAt,
    updatedAt: r.updatedAt,
    expandedCount: expandTemplateUrls(r.urls, r.pagesPerList).length,
  };
}

function validate(input: TemplateInput): { name: string; urls: string[]; pages: number } {
  if (!(TEMPLATE_SOURCES as readonly string[]).includes(input.source)) {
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
  const { urls, issues } = normalizeTemplateUrls(input.urlsText);
  if (issues.length > 0) {
    throw new TemplateError("invalid_urls", `${issues.length} satır geçersiz.`, issues);
  }
  if (urls.length === 0) throw new TemplateError("no_urls", "En az bir adres gerekli.");
  const wanted = urls.reduce(
    (n, u) =>
      n + (canonicalTrendyolProductUrl(u) != null || u.includes("?pi=") ? 1 : input.pagesPerList),
    0,
  );
  if (wanted > MAX_TEMPLATE_EXPANDED_URLS) {
    throw new TemplateError(
      "too_many_urls",
      `Sayfalar açıldığında en fazla ${MAX_TEMPLATE_EXPANDED_URLS} adres olabilir (şu an ${wanted}).`,
    );
  }
  return { name, urls, pages: input.pagesPerList };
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
          urls: row.urls.length,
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
      before: { source: row.source, name: row.name, urls: row.urls.length },
      after: null,
    });
  });
}
