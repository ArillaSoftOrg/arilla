/**
 * Admin statistics tool (decision 0368). Shipped in the web image as `/app/tools/admin-stats.mjs`.
 *
 * Writes only `admin_stat_snapshot` and `job_run`; everything else is read in READ ONLY
 * transactions. No model or paid calls. Heavy on large catalogs: full scans of offer/product.
 *
 * Environment:
 * - `ADMIN_STATS_SECTIONS`     comma separated subset (default: all sections, one after another)
 * - `ADMIN_STATS_TIMEOUT_MIN`  per statement limit in minutes (default 15, at most 30)
 */
import { pathToFileURL } from "node:url";
import { createDatabase } from "@arilla/db";
import { ADMIN_STAT_KEYS, type AdminStatKey } from "../src/admin/stat-snapshot.ts";
import { isAdminStatKey, refreshAdminStats } from "../src/admin/stats-refresh.ts";

async function main(): Promise<number> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL tanimli degil");
    return 2;
  }
  const requested = (process.env.ADMIN_STATS_SECTIONS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const unknown = requested.filter((value) => !isAdminStatKey(value));
  if (unknown.length > 0) {
    console.error(
      `bilinmeyen bolum: ${unknown.join(", ")} (gecerli: ${ADMIN_STAT_KEYS.join(", ")})`,
    );
    return 2;
  }
  const minutes = Number(process.env.ADMIN_STATS_TIMEOUT_MIN?.trim() || 15);
  process.env.DATABASE_APPLICATION_NAME = "arilla-admin-stats";
  // One connection holds the run lock, the other one works.
  process.env.DATABASE_POOL_MAX = "2";
  const db = createDatabase(url);

  const run = await refreshAdminStats(
    db,
    process.env.JOB_RUN_TRIGGER === "cron" ? "cron" : "manual",
    {
      ...(requested.length > 0 ? { sections: requested as AdminStatKey[] } : {}),
      ...(Number.isFinite(minutes) && minutes > 0 ? { timeoutMs: minutes * 60_000 } : {}),
    },
  );
  if (run.skipped) {
    console.log("atlandi: baska bir admin_stats kosusu suruyor");
    return 0;
  }
  for (const r of run.sections) {
    const note = r.error ?? r.incomplete;
    console.log(`${r.ok ? "tamam" : "HATA "} ${r.key} ${r.durationMs} ms${note ? ` ${note}` : ""}`);
  }
  return run.sections.every((r) => r.ok) ? 0 : 1;
}

const entry = process.argv[1] ?? "";
if (import.meta.url === pathToFileURL(entry).href || entry.endsWith("admin-stats.mjs")) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(error instanceof Error ? error.name : "error");
      process.exit(1);
    });
}
