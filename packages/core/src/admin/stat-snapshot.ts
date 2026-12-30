/**
 * Precomputed admin statistics (decision 0368). The request path only READS these rows; the batch
 * tool (`stats-refresh.ts`) writes them. A missing or unreadable row is reported as such and is never
 * turned into zero.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { readOnly } from "./bounds.ts";

export const ADMIN_STAT_KEYS = [
  "merchant_offers",
  "feed_members",
  "catalog_freshness",
  "catalog_quality",
  "seo",
] as const;
export type AdminStatKey = (typeof ADMIN_STAT_KEYS)[number];

export type AdminStat<T> =
  | { state: "ready"; data: T; computedAt: Date }
  /** Never computed. */
  | { state: "missing" }
  /** The snapshot could not be read; the rest of the page still renders. */
  | { state: "error" };

const READ_TIMEOUT_MS = 2_000;

export async function readAdminStat<T>(db: Database, key: AdminStatKey): Promise<AdminStat<T>> {
  try {
    const row = await readOnly(db, READ_TIMEOUT_MS, async (tx) => {
      const result = await tx.execute<{ payload: T; computed_at: string }>(
        sql`SELECT payload, computed_at FROM admin_stat_snapshot WHERE key = ${key}`,
      );
      return result.rows[0];
    });
    if (!row) return { state: "missing" };
    return { state: "ready", data: row.payload, computedAt: new Date(row.computed_at) };
  } catch {
    return { state: "error" };
  }
}

export async function writeAdminStat(
  db: Database,
  key: AdminStatKey,
  payload: unknown,
  computedAt: Date,
  durationMs: number,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO admin_stat_snapshot (key, payload, computed_at, duration_ms)
    VALUES (${key}, ${JSON.stringify(payload)}::jsonb, ${computedAt.toISOString()}::timestamptz,
            ${Math.max(0, Math.round(durationMs))})
    ON CONFLICT (key) DO UPDATE
       SET payload = EXCLUDED.payload, computed_at = EXCLUDED.computed_at,
           duration_ms = EXCLUDED.duration_ms
  `);
}
