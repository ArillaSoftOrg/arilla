/**
 * Yonetici tarayicisindan katalog toplama (karar 0117).
 *
 * TS yalniz `catalog_intake_record`, `collection_run` ve `collection_unit`
 * yazar; `offer`/`price_point` yazimi Python `feeds hb-merge`tir (mimari sinir).
 * Kota SISTEM seviyesindedir: tetikleyici (migration 0070) kosu rezervasyonunu
 * reddeder; buradaki hesap yalnizca arayuze "ne zaman" bilgisi verir.
 */
import { createHash } from "node:crypto";
import {
  catalogIntakeRecord,
  collectionRun,
  collectionSource,
  collectionUnit,
  collectionUsageDay,
  type Database,
  sourceProductSnapshot,
} from "@arilla/db";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { recordAdminEvent } from "../admin/audit.ts";
import { type AdminActor, assertCapability } from "../admin/capabilities.ts";
import { applyRunPresence } from "./discovery-presence.ts";
import {
  parseTrendyolRich,
  TRENDYOL_RICH_VERSION,
  type TrendyolRich,
} from "./extract-trendyol-rich.ts";
import {
  collectionSourceDef,
  isSourceFlagEnabled,
  type CollectionUnitKind as UnitKind,
} from "./sources.ts";
import { CONSISTENCY_RULE_VERSION, consistencyFlags } from "./trendyol-consistency.ts";
import { type RecordRejection, type ValidationRules, validateIntakeRecord } from "./validate.ts";

export const MAX_BATCH_RECORDS = 500;
export const MAX_BATCH_UNITS = 100;

export class CollectionError extends Error {
  readonly code: string;
  readonly detail?: string;
  constructor(code: string, detail?: string) {
    super(code);
    this.name = "CollectionError";
    this.code = code;
    this.detail = detail;
  }
}

const TRIGGER_CODES =
  /(collection_(?:source_unknown|disabled|quota_interval|quota_month|quota_week|quota_daily_requests|quota_monthly_requests|quota_monthly_products|run_not_open|run_expired|run_immutable|run_closed|requests_decrease|products_decrease|bytes_decrease|observed_at_out_of_range))(?![a-z_])/;

/**
 * Postgres tetikleyici istisnalari bilinen `collection_*` kodlariyla gelir. Surucu
 * hatasi sarmalar (mesaj sorgu metnini icerir); yalniz bilinen kodlar taninir.
 */
export function collectionErrorFrom(error: unknown): CollectionError | null {
  let current: unknown = error;
  let found: CollectionError | null = null;
  for (let i = 0; i < 5 && current; i++) {
    const e = current as { message?: unknown; detail?: unknown; cause?: unknown };
    if (typeof e.message === "string") {
      const m = TRIGGER_CODES.exec(e.message);
      if (m) {
        found = new CollectionError(
          m[1] as string,
          typeof e.detail === "string" ? e.detail : undefined,
        );
      }
    }
    current = e.cause;
  }
  return found;
}

// Kaynak basina kayit bicimi ve birim turleri tek kayittadir (`sources.ts`, karar 0230). Kota/izin
// politikasi veritabanindadir (`collection_source`, tetikleyici).

function assertSource(source: unknown): asserts source is string {
  if (typeof source !== "string" || !collectionSourceDef(source)) {
    throw new CollectionError("unknown_source");
  }
  if (!isSourceFlagEnabled(source)) throw new CollectionError("unknown_source");
}

export interface UsageWindow {
  requests: number;
  products: number;
}

/** UTC gun/ay kullanimi (karar 0124): rezerve edilen istek ve islenen urun. */
export interface UsageSnapshot {
  day: UsageWindow;
  month: UsageWindow;
  dayResetsAt: Date;
  monthResetsAt: Date;
}

export type QuotaBlock =
  | "disabled"
  | "open_run"
  | "interval"
  | "month"
  /** 0119: kayan 7 gunde en fazla kosu (`max_runs_per_week`). */
  | "week"
  | "daily_requests"
  | "monthly_requests"
  | "monthly_products";

export interface QuotaRemaining {
  /** null = o kota uygulanmaz. */
  requestsToday: number | null;
  requestsMonth: number | null;
  productsMonth: number | null;
}

/** Bugunku/aylik kullanim: `collection_usage_day` (en fazla 31 satir, PK araligi). */
export async function usageSnapshot(
  db: Database,
  source: string,
  now: Date = new Date(),
): Promise<UsageSnapshot> {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const monthStart = new Date(Date.UTC(y, m, 1));
  const monthEnd = new Date(Date.UTC(y, m + 1, 1));
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const rows = await db
    .select({
      day: collectionUsageDay.usageDate,
      requests: collectionUsageDay.requests,
      products: collectionUsageDay.products,
    })
    .from(collectionUsageDay)
    .where(
      and(
        eq(collectionUsageDay.source, source),
        gte(collectionUsageDay.usageDate, iso(monthStart)),
        lt(collectionUsageDay.usageDate, iso(monthEnd)),
      ),
    );
  const today = iso(now);
  const out: UsageSnapshot = {
    day: { requests: 0, products: 0 },
    month: { requests: 0, products: 0 },
    dayResetsAt: new Date(Date.UTC(y, m, now.getUTCDate() + 1)),
    monthResetsAt: monthEnd,
  };
  for (const r of rows) {
    out.month.requests += Number(r.requests);
    out.month.products += Number(r.products);
    if (r.day === today) {
      out.day.requests += Number(r.requests);
      out.day.products += Number(r.products);
    }
  }
  return out;
}

/** Kalan kota; politika sinirsizsa null. Negatif olmaz. */
export function remainingQuota(
  policy: {
    dailyMaxRequests: number | null;
    monthlyMaxRequests: number | null;
    monthlyMaxProducts: number | null;
  },
  usage: UsageSnapshot,
): QuotaRemaining {
  const left = (limit: number | null, used: number) =>
    limit === null ? null : Math.max(limit - used, 0);
  const daily = left(policy.dailyMaxRequests, usage.day.requests);
  const monthly = left(policy.monthlyMaxRequests, usage.month.requests);
  return {
    // Gunluk istek hakki, aylik kalani asamaz.
    requestsToday: daily === null ? monthly : monthly === null ? daily : Math.min(daily, monthly),
    requestsMonth: monthly,
    productsMonth: left(policy.monthlyMaxProducts, usage.month.products),
  };
}

export interface QuotaState {
  enabled: boolean;
  /** 0 = aralik kisiti yok (karar 0124). */
  minIntervalDays: number;
  /** null = ayda kosu sayisi sinirsiz. */
  maxRunsPerMonth: number | null;
  runsThisMonth: number;
  /** 0119: null = haftalik kosu tavani yok. */
  maxRunsPerWeek: number | null;
  /** Kayan son 7 gunde sayilan kosu. */
  runsThisWeek: number;
  /** Bu istekte YENI kosu rezervasyonu yapilabilir mi (tetikleyici yine son karari verir). */
  canStart: boolean;
  /** Acik kosu var ve kota devam etmeye izin veriyor. */
  canResume: boolean;
  blockedBy: QuotaBlock | null;
  nextAllowedAt: Date | null;
  usage: UsageSnapshot;
  remaining: QuotaRemaining;
  limits: {
    dailyMaxRequests: number | null;
    monthlyMaxRequests: number | null;
    monthlyMaxProducts: number | null;
  };
  /** Bir sonraki koşunun türü ve istek bütçesi (ilk yükleme ile güncelleme ayrı bütçelidir). */
  nextKind: "initial" | "refresh";
  nextMaxRequests: number;
  initialLoadExempt: boolean;
  permissionBasis: string;
  permissionNote: string | null;
}

export interface RunView {
  id: number;
  kind: "initial" | "refresh";
  status: string;
  reservedAt: Date;
  expiresAt: Date;
  closedAt: Date | null;
  requestsMade: number;
  /** HTTP isteginden once rezerve edilen toplam (>= requestsMade). */
  requestsReserved: number;
  productsCounted: number;
  maxRequests: number;
  maxBytes: number;
  bytesDownloaded: number;
  downloadApprovedBytes: number;
  checkpoint: Record<string, unknown> | null;
  summary: Record<string, unknown> | null;
}

export interface CatalogCollectionStatus {
  source: string;
  quota: QuotaState;
  openRun: RunView | null;
  recentRuns: RunView[];
}

function toRunView(r: typeof collectionRun.$inferSelect): RunView {
  return {
    id: r.id,
    kind: r.kind,
    status: r.status,
    reservedAt: r.reservedAt,
    expiresAt: r.expiresAt,
    closedAt: r.closedAt,
    requestsMade: r.requestsMade,
    requestsReserved: r.requestsReserved,
    productsCounted: r.productsCounted,
    maxRequests: r.maxRequests,
    maxBytes: r.maxBytes,
    bytesDownloaded: r.bytesDownloaded,
    downloadApprovedBytes: r.downloadApprovedBytes,
    checkpoint: r.checkpoint,
    summary: r.summary,
  };
}

/** Suresi dolmus acik kosu kapatilir (tetikleyici kapali kosuyu yeniden acmaz). */
async function expireStaleRuns(db: Database, source: string): Promise<void> {
  await db
    .update(collectionRun)
    .set({ status: "aborted", summary: sql`jsonb_build_object('reason', 'expired')` })
    .where(
      and(
        eq(collectionRun.source, source),
        eq(collectionRun.status, "open"),
        sql`${collectionRun.expiresAt} <= now()`,
      ),
    );
}

export async function getCollectionStatus(
  db: Database,
  actor: AdminActor,
  source: string,
  now: Date = new Date(),
): Promise<CatalogCollectionStatus> {
  assertCapability(actor, "catalog.write");
  assertSource(source);
  await expireStaleRuns(db, source);
  const [policy] = await db
    .select()
    .from(collectionSource)
    .where(eq(collectionSource.source, source));
  if (!policy) throw new CollectionError("unknown_source");
  const runs = await db
    .select()
    .from(collectionRun)
    .where(eq(collectionRun.source, source))
    .orderBy(desc(collectionRun.reservedAt))
    .limit(12);
  // Sayimlar SQL'de: 0119 ile ayda yuzlerce kosu olabilir, son 12 satir yetmez. Tetikleyiciyle
  // ayni kural: `released` sayilmaz; ilk yukleme kota disi beyan edildiyse (declared_extended +
  // not) araliga/haftaya/aya sayilmaz.
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const weekStart = new Date(now.getTime() - 7 * 86_400_000);
  const [agg] = await db
    .select({
      any: sql<number>`count(*)`,
      last: sql<
        string | null
      >`max(${collectionRun.reservedAt}) FILTER (WHERE NOT (${collectionRun.kind} = 'initial' AND ${policy.initialLoadExempt}))`,
      month: sql<number>`count(*) FILTER (WHERE ${collectionRun.reservedAt} >= ${monthStart.toISOString()}::timestamptz AND NOT (${collectionRun.kind} = 'initial' AND ${policy.initialLoadExempt}))`,
      week: sql<number>`count(*) FILTER (WHERE ${collectionRun.reservedAt} > ${weekStart.toISOString()}::timestamptz AND NOT (${collectionRun.kind} = 'initial' AND ${policy.initialLoadExempt}))`,
      weekOldest: sql<
        string | null
      >`min(${collectionRun.reservedAt}) FILTER (WHERE ${collectionRun.reservedAt} > ${weekStart.toISOString()}::timestamptz AND NOT (${collectionRun.kind} = 'initial' AND ${policy.initialLoadExempt}))`,
    })
    .from(collectionRun)
    .where(and(eq(collectionRun.source, source), sql`${collectionRun.status} <> 'released'`));
  const anyCounted = Number(agg?.any ?? 0) > 0;
  const runsThisMonth = Number(agg?.month ?? 0);
  const runsThisWeek = Number(agg?.week ?? 0);
  const last = agg?.last ? new Date(agg.last) : null;
  let nextAllowedAt =
    last && policy.minIntervalDays > 0
      ? new Date(last.getTime() + policy.minIntervalDays * 86_400_000)
      : null;
  const weekFull = policy.maxRunsPerWeek !== null && runsThisWeek >= policy.maxRunsPerWeek;
  if (weekFull && agg?.weekOldest) {
    // Penceredeki en eski kosu 7 gunu doldurunca bir hak acilir (yaklasik; tetikleyici son soz).
    const byWeek = new Date(new Date(agg.weekOldest).getTime() + 7 * 86_400_000);
    if (!nextAllowedAt || byWeek > nextAllowedAt) nextAllowedAt = byWeek;
  }
  const open = runs.find((r) => r.status === "open") ?? null;
  const usage = await usageSnapshot(db, source, now);
  const limits = {
    dailyMaxRequests: policy.dailyMaxRequests,
    monthlyMaxRequests: policy.monthlyMaxRequests,
    monthlyMaxProducts: policy.monthlyMaxProducts,
  };
  const remaining = remainingQuota(limits, usage);
  // Hacim kotasi (karar 0124): bugun/bu ay istek ve ay urun hakki bitmisse yeni kosu da, rezervasyon da yok.
  let volumeBlock: QuotaBlock | null = null;
  if (remaining.requestsMonth === 0) volumeBlock = "monthly_requests";
  else if (remaining.productsMonth === 0) volumeBlock = "monthly_products";
  else if (remaining.requestsToday === 0) volumeBlock = "daily_requests";
  let blockedBy: QuotaState["blockedBy"] = null;
  if (!policy.enabled) blockedBy = "disabled";
  else if (open) blockedBy = "open_run";
  else if (weekFull) blockedBy = "week";
  else if (nextAllowedAt && now < nextAllowedAt) blockedBy = "interval";
  else if (policy.maxRunsPerMonth !== null && runsThisMonth >= policy.maxRunsPerMonth) {
    blockedBy = "month";
  } else if (volumeBlock) blockedBy = volumeBlock;
  return {
    source,
    quota: {
      enabled: policy.enabled,
      minIntervalDays: policy.minIntervalDays,
      maxRunsPerMonth: policy.maxRunsPerMonth,
      runsThisMonth,
      maxRunsPerWeek: policy.maxRunsPerWeek,
      runsThisWeek,
      canStart: blockedBy === null,
      canResume: policy.enabled && open !== null && volumeBlock === null,
      blockedBy,
      nextAllowedAt,
      usage,
      remaining,
      limits,
      nextKind: anyCounted ? "refresh" : "initial",
      nextMaxRequests: anyCounted ? policy.refreshMaxRequests : policy.initialMaxRequests,
      initialLoadExempt: policy.initialLoadExempt,
      permissionBasis: policy.permissionBasis,
      permissionNote: policy.permissionNote,
    },
    openRun: open ? toRunView(open) : null,
    recentRuns: runs.slice(0, 6).map(toRunView),
  };
}

export interface StartRunInput {
  source: string;
  options?: { queries?: number; maxPages?: number };
}

/** Kota tetikleyicisi reddederse `CollectionError` (collection_quota_*) firlatir. */
export async function startCollectionRun(
  db: Database,
  actor: AdminActor,
  input: StartRunInput,
): Promise<RunView> {
  assertCapability(actor, "catalog.write");
  assertSource(input.source);
  await expireStaleRuns(db, input.source);
  const options = {
    queries: Math.min(Math.max(Number(input.options?.queries) || 0, 0), 5000),
    maxPages: Math.min(Math.max(Number(input.options?.maxPages) || 1, 1), 50),
  };
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(collectionRun)
        .values({
          source: input.source,
          startedBy: actor.userId,
          // Tetikleyici bu ikisini politikadan yeniden yazar.
          expiresAt: new Date(),
          maxRequests: 1,
          options,
        })
        .returning();
      if (!row) throw new CollectionError("insert_failed");
      await recordAdminEvent(tx, {
        actor,
        action: "catalog_collection.start",
        targetType: "collection_run",
        targetId: row.id,
        before: null,
        after: { source: input.source, maxRequests: row.maxRequests },
      });
      return toRunView(row);
    });
  } catch (error) {
    const mapped = collectionErrorFrom(error);
    if (mapped) throw mapped;
    // Acik kosu zaten var (kismi benzersiz indeks).
    if (
      /collection_run_one_open_uniq/.test(
        String((error as { cause?: { message?: string } })?.cause?.message ?? error),
      )
    ) {
      throw new CollectionError("collection_run_already_open");
    }
    throw error;
  }
}

export interface UnitInput {
  /** Kapsam birimi turu; verilmezse "query" (Hepsiburada). Kaynagin izin verdigi turlerden olmali. */
  kind?: UnitKind;
  /** Birim anahtari: sorgu (Hepsiburada), contentId ya da liste yolu (Trendyol). */
  query: string;
  page: number;
  status: "done" | "empty" | "failed" | "blocked";
  itemsFound: number;
  itemsNew: number;
  totalHint?: number | null;
  errorCode?: string | null;
  fetchedAt: string;
}

export interface BatchInput {
  runId: number;
  records: unknown[];
  units: UnitInput[];
  /** Tarayicinin bu kosuda attigi toplam kaynak istegi (azalamaz). */
  requestsMade: number;
  checkpoint?: Record<string, unknown> | null;
}

export interface BatchResult {
  inserted: number;
  duplicates: number;
  rejected: number;
  rejectedByCode: Partial<Record<RecordRejection, number>>;
  requestsMade: number;
}

const UNIT_ERROR = /^[a-z0-9_]{2,60}$/;

export async function submitCollectionBatch(
  db: Database,
  actor: AdminActor,
  input: BatchInput,
  now: Date = new Date(),
): Promise<BatchResult> {
  assertCapability(actor, "catalog.write");
  if (!(Number.isSafeInteger(input.runId) && input.runId > 0)) throw new CollectionError("bad_run");
  if (!Array.isArray(input.records) || input.records.length > MAX_BATCH_RECORDS) {
    throw new CollectionError("batch_too_large");
  }
  if (!Array.isArray(input.units) || input.units.length > MAX_BATCH_UNITS) {
    throw new CollectionError("batch_too_large");
  }
  if (!(Number.isSafeInteger(input.requestsMade) && input.requestsMade >= 0)) {
    throw new CollectionError("bad_requests");
  }
  try {
    return await db.transaction(async (tx) => {
      const [run] = await tx
        .select()
        .from(collectionRun)
        .where(eq(collectionRun.id, input.runId))
        .for("update");
      if (run?.status !== "open") throw new CollectionError("collection_run_not_open");
      if (now.getTime() >= run.expiresAt.getTime())
        throw new CollectionError("collection_run_expired");
      if (run.startedBy !== actor.userId) throw new CollectionError("run_owned_by_other");
      if (input.requestsMade > run.maxRequests)
        throw new CollectionError("request_budget_exceeded");
      if (input.requestsMade < run.requestsMade) throw new CollectionError("bad_requests");

      const [policy] = await tx
        .select()
        .from(collectionSource)
        .where(eq(collectionSource.source, run.source));
      if (!policy?.enabled) throw new CollectionError("collection_disabled");

      const config = collectionSourceDef(run.source);
      if (!config || !isSourceFlagEnabled(run.source)) throw new CollectionError("unknown_source");
      const rules: ValidationRules = { ...config.rules, now, runStart: run.reservedAt };
      const rejectedByCode: Partial<Record<RecordRejection, number>> = {};
      const valid = [];
      // Karar 0286: izinli zengin urun bilgisi (yalniz Trendyol urun sayfasi); gecersizse yalniz o atilir.
      const richByExternalId = new Map<string, TrendyolRich>();
      const seen = new Set<string>();
      let duplicatesInBatch = 0;
      for (const raw of input.records) {
        const result = validateIntakeRecord(raw, rules);
        if (!result.ok) {
          rejectedByCode[result.code] = (rejectedByCode[result.code] ?? 0) + 1;
          continue;
        }
        if (seen.has(result.record.externalId)) {
          duplicatesInBatch += 1;
          continue;
        }
        seen.add(result.record.externalId);
        valid.push(result.record);
        if (run.source === "trendyol" && result.record.sourcePage === "product_page") {
          const rich = parseTrendyolRich((raw as Record<string, unknown>).rich);
          if (rich) richByExternalId.set(result.record.externalId, rich);
        }
      }
      const rejected = input.records.length - valid.length - duplicatesInBatch;

      let inserted = 0;
      if (valid.length > 0) {
        const rows = await tx
          .insert(catalogIntakeRecord)
          .values(
            valid.map((r) => ({
              runId: run.id,
              externalId: r.externalId,
              title: r.title,
              url: r.url,
              priceMinor: r.priceMinor,
              listPriceMinor: r.listPriceMinor,
              currency: r.currency,
              inStock: r.inStock,
              imageUrl: r.imageUrl,
              brand: r.brand,
              categoryRaw: r.categoryRaw,
              sellerExternalId: r.sellerExternalId,
              sellerName: r.sellerName,
              variantLabel: r.variantLabel,
              gtin: r.gtin,
              foundVia: r.foundVia,
              sourceObservedAt: r.sourceObservedAt,
              imageUrls: r.imageUrls,
              groupExternalId: r.groupExternalId,
              variantExternalId: r.variantExternalId,
              basketPriceMinor: r.basketPriceMinor,
              attributes: r.attributes,
              sourcePage: r.sourcePage,
            })),
          )
          .onConflictDoNothing({
            target: [catalogIntakeRecord.runId, catalogIntakeRecord.externalId],
          })
          .returning({ id: catalogIntakeRecord.id });
        inserted = rows.length;

        const snapshots = valid.flatMap((r) => {
          const rich = richByExternalId.get(r.externalId);
          return rich
            ? [snapshotRow(run.id, run.source, r.externalId, r.title, r.sourceObservedAt, rich)]
            : [];
        });
        if (snapshots.length > 0) {
          await tx
            .insert(sourceProductSnapshot)
            .values(snapshots)
            .onConflictDoNothing({
              target: [sourceProductSnapshot.runId, sourceProductSnapshot.externalId],
            });
        }
      }

      for (const u of input.units) {
        const query = typeof u.query === "string" ? u.query.trim().slice(0, 200) : "";
        const fetched = new Date(u.fetchedAt);
        if (
          !query ||
          !Number.isSafeInteger(u.page) ||
          u.page < 1 ||
          u.page > 200 ||
          !["done", "empty", "failed", "blocked"].includes(u.status) ||
          !Number.isSafeInteger(u.itemsFound) ||
          u.itemsFound < 0 ||
          !Number.isSafeInteger(u.itemsNew) ||
          u.itemsNew < 0 ||
          Number.isNaN(fetched.getTime())
        ) {
          throw new CollectionError("bad_unit");
        }
        const kind: UnitKind = u.kind ?? "query";
        if (!config.unitKinds.includes(kind)) throw new CollectionError("bad_unit");
        const errorCode = u.errorCode && UNIT_ERROR.test(u.errorCode) ? u.errorCode : null;
        await tx
          .insert(collectionUnit)
          .values({
            runId: run.id,
            kind,
            unitKey: query,
            page: u.page,
            status: u.status,
            itemsFound: u.itemsFound,
            itemsNew: Math.min(u.itemsNew, u.itemsFound),
            totalHint:
              Number.isSafeInteger(u.totalHint) && (u.totalHint as number) >= 0
                ? (u.totalHint as number)
                : null,
            errorCode,
            fetchedAt: fetched,
          })
          .onConflictDoUpdate({
            target: [
              collectionUnit.runId,
              collectionUnit.kind,
              collectionUnit.unitKey,
              collectionUnit.page,
            ],
            set: {
              status: u.status,
              itemsFound: u.itemsFound,
              itemsNew: Math.min(u.itemsNew, u.itemsFound),
              errorCode,
              fetchedAt: fetched,
            },
          });
      }

      const checkpoint =
        input.checkpoint && typeof input.checkpoint === "object" ? input.checkpoint : null;
      await tx
        .update(collectionRun)
        .set({ requestsMade: input.requestsMade, ...(checkpoint ? { checkpoint } : {}) })
        .where(eq(collectionRun.id, run.id));
      return {
        inserted,
        duplicates: duplicatesInBatch + (valid.length - inserted),
        rejected,
        rejectedByCode,
        requestsMade: input.requestsMade,
      };
    });
  } catch (error) {
    const mapped = collectionErrorFrom(error);
    if (mapped) throw mapped;
    throw error;
  }
}

export interface CoverageReport {
  runId: number;
  uniqueRecords: number;
  pendingMerge: number;
  queries: number;
  pagesFetched: number;
  itemsSeen: number;
  failedUnits: number;
  blockedUnits: number;
  /** Alan dolulugu (karar 0244): tam kategori yolu, ozellik tablosu, barkod tasiyan kayit. */
  recordsWithCategoryPath: number;
  recordsWithAttributes: number;
  recordsWithGtin: number;
  /** Sayfa tavaninda kesilen (son sayfa hala yeni urun getiriyordu) sorgu sayisi. */
  queriesCappedByPageLimit: number;
  /** Ilk sayfadan sonra sayfalama yeni urun getirmeyen sorgular: sayfalama dogrulanamadi. */
  queriesPaginationUnconfirmed: number;
  /** Trendyol (0118): acilan urun sayfasi ve liste sayfasi sayilari. */
  productPages: number;
  listingPages: number;
  note: string;
}

export async function coverageReport(
  db: Database,
  actor: AdminActor,
  runId: number,
): Promise<CoverageReport> {
  assertCapability(actor, "catalog.write");
  const units = await db.select().from(collectionUnit).where(eq(collectionUnit.runId, runId));
  const byQuery = new Map<string, (typeof units)[number][]>();
  for (const u of units) {
    if (u.kind !== "query") continue;
    const list = byQuery.get(u.unitKey) ?? [];
    list.push(u);
    byQuery.set(u.unitKey, list);
  }
  let capped = 0;
  let unconfirmed = 0;
  for (const pages of byQuery.values()) {
    pages.sort((a, b) => a.page - b.page);
    const last = pages[pages.length - 1];
    if (last && last.status === "done" && last.itemsNew > 0) capped += 1;
    if (pages.length > 1 && pages.slice(1).every((p) => p.itemsNew === 0)) unconfirmed += 1;
  }
  const [counts] = await db
    .select({
      total: sql<number>`count(*)::int`,
      pending: sql<number>`count(*) FILTER (WHERE merged_at IS NULL)::int`,
      withPath: sql<number>`count(*) FILTER (WHERE position(' > ' IN ${catalogIntakeRecord.categoryRaw}) > 0)::int`,
      withAttributes: sql<number>`count(${catalogIntakeRecord.attributes})::int`,
      withGtin: sql<number>`count(${catalogIntakeRecord.gtin})::int`,
    })
    .from(catalogIntakeRecord)
    .where(eq(catalogIntakeRecord.runId, runId));
  return {
    runId,
    uniqueRecords: counts?.total ?? 0,
    pendingMerge: counts?.pending ?? 0,
    queries: byQuery.size,
    pagesFetched: units.filter((u) => u.status === "done" || u.status === "empty").length,
    itemsSeen: units.reduce((s, u) => s + u.itemsFound, 0),
    failedUnits: units.filter((u) => u.status === "failed").length,
    blockedUnits: units.filter((u) => u.status === "blocked").length,
    recordsWithCategoryPath: counts?.withPath ?? 0,
    recordsWithAttributes: counts?.withAttributes ?? 0,
    recordsWithGtin: counts?.withGtin ?? 0,
    queriesCappedByPageLimit: capped,
    queriesPaginationUnconfirmed: unconfirmed,
    productPages: units.filter((u) => u.kind === "product_page").length,
    listingPages: units.filter((u) => u.kind === "listing_page").length,
    note: "Kapsam yalnizca taranan sorgu/sayfalarla sinirlidir; kaynagin tum katalogu varsayilmaz.",
  };
}

export async function closeCollectionRun(
  db: Database,
  actor: AdminActor,
  input: { runId: number; outcome: "completed" | "aborted" },
): Promise<CoverageReport> {
  assertCapability(actor, "catalog.write");
  if (input.outcome !== "completed" && input.outcome !== "aborted") {
    throw new CollectionError("bad_outcome");
  }
  const report = await coverageReport(db, actor, input.runId);
  try {
    await db.transaction(async (tx) => {
      const [run] = await tx
        .select()
        .from(collectionRun)
        .where(eq(collectionRun.id, input.runId))
        .for("update");
      if (run?.status !== "open") throw new CollectionError("collection_run_not_open");
      // Hic istek REZERVE edilmeden birakilan kosu kotadan dusulur (rezerve istek defterde kalir).
      const status = run.requestsReserved === 0 ? "released" : input.outcome;
      await tx
        .update(collectionRun)
        .set({ status, summary: report as unknown as Record<string, unknown> })
        .where(eq(collectionRun.id, run.id));
      await recordAdminEvent(tx, {
        actor,
        action: "catalog_collection.close",
        targetType: "collection_run",
        targetId: run.id,
        before: { status: run.status },
        after: { status, uniqueRecords: report.uniqueRecords, requests: run.requestsMade },
      });
      // Karar 0140: yalnızca tamamlanmış ve kapsamı doğrulanmış koşu kaldırılma hesabına girer.
      if (status === "completed") {
        const presence = await applyRunPresence(tx as unknown as Database, {
          source: run.source,
          runId: run.id,
        });
        if (presence.applied) {
          await recordAdminEvent(tx, {
            actor,
            action: "catalog_collection.presence",
            targetType: "collection_run",
            targetId: run.id,
            before: null,
            after: { seen: presence.seen, missed: presence.missed, removed: presence.removed },
          });
        }
      }
    });
  } catch (error) {
    const mapped = collectionErrorFrom(error);
    if (mapped) throw mapped;
    throw error;
  }
  return report;
}

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

/** Karar 0286: dogrulanmis zengin bilgiden `source_product_snapshot` satiri (celiski bayraklariyla). */
function snapshotRow(
  runId: number,
  source: string,
  externalId: string,
  title: string,
  observedAt: Date,
  rich: TrendyolRich,
) {
  return {
    runId,
    source,
    externalId,
    observedAt,
    extractorVersion: TRENDYOL_RICH_VERSION,
    ruleVersion: CONSISTENCY_RULE_VERSION,
    contentHash: sha256(JSON.stringify(rich)),
    productCode: rich.productCode,
    groupExternalId: rich.groupExternalId,
    brandExternalId: rich.brandId,
    webBrandExternalId: rich.webBrandId,
    webBrandUrl: rich.webBrandUrl,
    categoryExternalId: rich.categoryId,
    categoryIdPath: rich.categoryIdPath,
    categoryNamePath: rich.categoryNamePath,
    webCategoryPath: rich.webCategoryPath,
    hasHtmlContent: rich.hasHtmlContent,
    genderId: rich.gender?.id ?? null,
    genderLabel: rich.gender?.name ?? null,
    webGenderId: rich.webGender?.id ?? null,
    webGenderLabel: rich.webGender?.name ?? null,
    slicing: rich.slicing,
    attributes: rich.attributes as unknown as Record<string, unknown>[],
    variants: rich.variants as unknown as Record<string, unknown>[],
    descriptionText: rich.descriptionText,
    descriptionHash: rich.descriptionText ? sha256(rich.descriptionText) : null,
    consistencyFlags: consistencyFlags(title, rich.attributes) as unknown as Record<
      string,
      unknown
    >[],
  };
}
