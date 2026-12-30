/**
 * Batch computation of the admin statistics (decision 0368). Runs from the scheduled tool only,
 * never from a request. Each section is independent: a failing section keeps its previous snapshot
 * (with its old timestamp) and is reported in `job_run`; nothing is ever written as zero.
 */
import type { Database, JobRunTrigger } from "@arilla/db";
import { withJobRun } from "../ops/job-run.ts";
import { batchReadOnly } from "./bounds.ts";
import type { AdminActor } from "./capabilities.ts";
import { getCatalogQualityReport } from "./catalog-quality.ts";
import { computeFeedMemberStats } from "./feeds.ts";
import { computeMerchantOfferStats } from "./merchants.ts";
import { getCatalogFreshness } from "./quality-insights.ts";
import { getSeoDiagnostics } from "./seo.ts";
import { ADMIN_STAT_KEYS, type AdminStatKey, writeAdminStat } from "./stat-snapshot.ts";

export const ADMIN_STATS_JOB = "admin_stats";
export const ADMIN_STATS_DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;
/** Whole quality report: after this the remaining checks are "unknown", not run. */
const QUALITY_BUDGET_MS = 2 * 60 * 60 * 1000;

/** The batch has no user; the compute functions only check the capability and write no audit. */
const BATCH_ACTOR: AdminActor = { userId: 0, role: "admin" };

export function isAdminStatKey(value: string): value is AdminStatKey {
  return (ADMIN_STAT_KEYS as readonly string[]).includes(value);
}

async function compute(db: Database, key: AdminStatKey, timeoutMs: number): Promise<unknown> {
  const options = { read: batchReadOnly, timeoutMs };
  switch (key) {
    case "merchant_offers":
      return computeMerchantOfferStats(db, options);
    case "feed_members":
      return computeFeedMemberStats(db, options);
    case "catalog_freshness":
      return getCatalogFreshness(db, BATCH_ACTOR, new Date(), options);
    case "catalog_quality": {
      const report = await getCatalogQualityReport(db, BATCH_ACTOR, {
        ...options,
        budgetMs: QUALITY_BUDGET_MS,
        concurrency: 1,
      });
      if (report.findings.every((f) => f.severity === "unknown")) {
        throw new Error("every quality check failed");
      }
      return report;
    }
    case "seo":
      return getSeoDiagnostics(db, BATCH_ACTOR, options);
  }
}

export interface AdminStatsSectionResult {
  key: AdminStatKey;
  ok: boolean;
  durationMs: number;
  /** Error class and SQLSTATE only. */
  error?: string;
}

function errorLabel(error: unknown): string {
  const code = (error as { cause?: { code?: unknown } })?.cause?.code;
  const name = error instanceof Error ? error.name : "Error";
  return typeof code === "string" ? `${name} ${code}` : name;
}

export async function refreshAdminStats(
  db: Database,
  trigger: JobRunTrigger,
  options: { sections?: readonly AdminStatKey[]; timeoutMs?: number } = {},
): Promise<AdminStatsSectionResult[]> {
  const sections = options.sections ?? ADMIN_STAT_KEYS;
  const timeoutMs = options.timeoutMs ?? ADMIN_STATS_DEFAULT_TIMEOUT_MS;

  return withJobRun(
    db,
    ADMIN_STATS_JOB,
    trigger,
    async () => {
      const results: AdminStatsSectionResult[] = [];
      for (const key of sections) {
        const startedAt = new Date();
        try {
          const payload = await compute(db, key, timeoutMs);
          const durationMs = Date.now() - startedAt.getTime();
          await writeAdminStat(db, key, payload, startedAt, durationMs);
          results.push({ key, ok: true, durationMs });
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
    },
    (results) => {
      const failed = results.filter((r) => !r.ok);
      return {
        status:
          failed.length === 0 ? "success" : failed.length === results.length ? "failed" : "partial",
        detail: Object.fromEntries(results.map((r) => [`${r.key}_ms`, r.durationMs])),
        errorSummary: failed.map((r) => `${r.key}: ${r.error}`).join("; ") || null,
      };
    },
  );
}
