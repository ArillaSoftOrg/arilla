/**
 * Batch computation of the admin statistics (decision 0368). Runs from the scheduled tool only,
 * never from a request. Each section is independent: a failing section keeps its previous snapshot
 * (with its old timestamp) and is reported in `job_run`; nothing is ever written as zero. Inside a
 * section, a failed quality check or sitemap count keeps its last good value with its old time.
 * Only one run at a time: a session advisory lock covers the timer and manual runs alike.
 */
import type { Database, JobRunTrigger } from "@arilla/db";
import { withJobRun } from "../ops/job-run.ts";
import { batchReadOnly } from "./bounds.ts";
import type { AdminActor } from "./capabilities.ts";
import {
  type CatalogQualityFinding,
  type CatalogQualityReport,
  getCatalogQualityReport,
} from "./catalog-quality.ts";
import { computeFeedMemberStats } from "./feeds.ts";
import { computeMerchantOfferStats } from "./merchants.ts";
import { getCatalogFreshness } from "./quality-insights.ts";
import { getSeoDiagnostics, type SeoDiagnostics } from "./seo.ts";
import {
  ADMIN_STAT_KEYS,
  type AdminStatKey,
  readAdminStat,
  writeAdminStat,
} from "./stat-snapshot.ts";

export const ADMIN_STATS_JOB = "admin_stats";
export const ADMIN_STATS_LOCK = "admin_stats";
export const ADMIN_STATS_DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;
/** Whole quality report: after this the remaining checks are "unknown", not run. */
const QUALITY_BUDGET_MS = 2 * 60 * 60 * 1000;

/** The batch has no user; the compute functions only check the capability and write no audit. */
const BATCH_ACTOR: AdminActor = { userId: 0, role: "admin" };

export function isAdminStatKey(value: string): value is AdminStatKey {
  return (ADMIN_STAT_KEYS as readonly string[]).includes(value);
}

interface Computed {
  payload: unknown;
  /** Set when parts of the section failed (the last good value was kept where there was one). */
  incomplete?: string;
}

/** The previous snapshot, needed to keep good parts. Unreadable is an error: never overwrite blind. */
async function previousSnapshot<T>(db: Database, key: AdminStatKey): Promise<T | null> {
  const stored = await readAdminStat<T>(db, key);
  if (stored.state === "error") throw new Error("previous snapshot unreadable");
  return stored.state === "ready" ? stored.data : null;
}

/** Replaces each failed ("unknown") finding by the last good one for the same key. */
export function keepLastGoodFindings(
  next: CatalogQualityReport,
  previous: CatalogQualityReport | null,
): CatalogQualityReport {
  const good = new Map<string, CatalogQualityFinding>(
    (previous?.findings ?? []).filter((f) => f.severity !== "unknown").map((f) => [f.key, f]),
  );
  const carriedFrom: Record<string, string> = {};
  const findings = next.findings.map((finding) => {
    const last = finding.severity === "unknown" ? good.get(finding.key) : undefined;
    if (!last || !previous) return finding;
    carriedFrom[finding.key] =
      previous.carriedFrom?.[finding.key] ?? new Date(previous.checkedAt).toISOString();
    return last;
  });
  return Object.keys(carriedFrom).length > 0
    ? { ...next, findings, carriedFrom }
    : { ...next, findings };
}

export function keepLastGoodSitemap(
  next: SeoDiagnostics,
  previous: SeoDiagnostics | null,
): SeoDiagnostics {
  if (next.sitemap || !previous?.sitemap) return next;
  return {
    ...next,
    sitemap: previous.sitemap,
    sitemapCarriedFrom: previous.sitemapCarriedFrom ?? new Date(previous.generatedAt).toISOString(),
  };
}

async function compute(db: Database, key: AdminStatKey, timeoutMs: number): Promise<Computed> {
  const options = { read: batchReadOnly, timeoutMs };
  switch (key) {
    case "merchant_offers":
      return { payload: await computeMerchantOfferStats(db, options) };
    case "feed_members":
      return { payload: await computeFeedMemberStats(db, options) };
    case "catalog_freshness":
      return { payload: await getCatalogFreshness(db, BATCH_ACTOR, new Date(), options) };
    case "catalog_quality": {
      const report = await getCatalogQualityReport(db, BATCH_ACTOR, {
        ...options,
        budgetMs: QUALITY_BUDGET_MS,
        concurrency: 1,
      });
      const failed = report.findings.filter((f) => f.severity === "unknown").length;
      if (failed === report.findings.length) throw new Error("every quality check failed");
      if (failed === 0) return { payload: report };
      return {
        payload: keepLastGoodFindings(report, await previousSnapshot(db, key)),
        incomplete: `${failed} checks failed`,
      };
    }
    case "seo": {
      const seo = await getSeoDiagnostics(db, BATCH_ACTOR, options);
      if (seo.sitemap) return { payload: seo };
      return {
        payload: keepLastGoodSitemap(seo, await previousSnapshot(db, key)),
        incomplete: "sitemap count failed",
      };
    }
  }
}

export interface AdminStatsSectionResult {
  key: AdminStatKey;
  ok: boolean;
  durationMs: number;
  /** Error class and SQLSTATE only. */
  error?: string;
  incomplete?: string;
}

/**
 * Runs `fn` while holding the job's session advisory lock on a dedicated connection; returns `null`
 * when another run holds it. The connection is destroyed afterwards, which releases the lock even if
 * the process dies.
 */
async function withRunLock<T>(db: Database, fn: () => Promise<T>): Promise<T | null> {
  const client = await db.$client.connect();
  // A dropped idle connection must not crash the run; the queries use other connections.
  const ignore = () => {};
  client.on("error", ignore);
  try {
    const locked = await client.query<{ ok: boolean }>(
      "SELECT pg_try_advisory_lock(hashtext($1)) AS ok",
      [ADMIN_STATS_LOCK],
    );
    return locked.rows[0]?.ok ? await fn() : null;
  } finally {
    client.off("error", ignore);
    client.release(true);
  }
}

function errorLabel(error: unknown): string {
  const code = (error as { cause?: { code?: unknown } })?.cause?.code;
  const name = error instanceof Error ? error.name : "Error";
  return typeof code === "string" ? `${name} ${code}` : name;
}

export interface AdminStatsRun {
  /** true: another run holds the lock; nothing was computed. */
  skipped: boolean;
  sections: AdminStatsSectionResult[];
}

async function refreshSections(
  db: Database,
  sections: readonly AdminStatKey[],
  timeoutMs: number,
): Promise<AdminStatsSectionResult[]> {
  const results: AdminStatsSectionResult[] = [];
  for (const key of sections) {
    const startedAt = new Date();
    try {
      const { payload, incomplete } = await compute(db, key, timeoutMs);
      const durationMs = Date.now() - startedAt.getTime();
      await writeAdminStat(db, key, payload, startedAt, durationMs);
      results.push({ key, ok: true, durationMs, ...(incomplete ? { incomplete } : {}) });
    } catch (error) {
      results.push({
        key,
        ok: false,
        durationMs: Date.now() - startedAt.getTime(),
        error: errorLabel(error),
      });
    }
  }
  return results;
}

export async function refreshAdminStats(
  db: Database,
  trigger: JobRunTrigger,
  options: { sections?: readonly AdminStatKey[]; timeoutMs?: number } = {},
): Promise<AdminStatsRun> {
  const sections = options.sections ?? ADMIN_STAT_KEYS;
  const timeoutMs = options.timeoutMs ?? ADMIN_STATS_DEFAULT_TIMEOUT_MS;

  return withJobRun(
    db,
    ADMIN_STATS_JOB,
    trigger,
    async (): Promise<AdminStatsRun> => {
      const results = await withRunLock(db, () => refreshSections(db, sections, timeoutMs));
      return { skipped: results === null, sections: results ?? [] };
    },
    (run) => {
      // Karar 0174: a skipped run does not reset the "overdue" clock.
      if (run.skipped) return { status: "partial", detail: { outcome: "skipped_locked" } };
      const failed = run.sections.filter((r) => !r.ok);
      const problems = run.sections.filter((r) => !r.ok || r.incomplete);
      return {
        status:
          problems.length === 0
            ? "success"
            : failed.length === run.sections.length
              ? "failed"
              : "partial",
        detail: Object.fromEntries(run.sections.map((r) => [`${r.key}_ms`, r.durationMs])),
        errorSummary:
          problems.map((r) => `${r.key}: ${r.error ?? r.incomplete}`).join("; ") || null,
      };
    },
  );
}
