/**
 * Unanswered searches, kept so the server-side store crawler can look for the product (decision 0389).
 *
 * Only the normalised product text is stored: no user, session or IP. The same privacy filters as the
 * search quality summary apply. `PRODUCT_DEMAND=on` enables it; off by default. Nothing here calls a
 * model or leaves the database, and nothing is promised to the user.
 */

import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { isRestrictedText } from "../safety/adult-content.ts";
import { normalizeQueryText } from "./normalize.ts";
import { isSearchQualityRecordable } from "./quality.ts";

export const DEMAND_QUERY_MIN = 3;
export const DEMAND_QUERY_MAX = 120;
/** New distinct demands accepted in 24 hours; repeats of a known one are always counted. */
export const DEMAND_NEW_PER_DAY = 1000;

export type DemandOutcome = "recorded" | "skipped" | "failed";

export function isProductDemandEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.PRODUCT_DEMAND?.trim().toLowerCase() === "on";
}

/**
 * The catalog did not have what was asked: nothing at all, or only near matches ("Birebir eşleşme
 * yok"). A search cut short by a timeout says nothing about the catalog.
 */
export function isUnanswered(outcome: {
  mode: "results" | "fallback" | "empty";
  trace: { truncated?: boolean };
}): boolean {
  return outcome.mode !== "results" && !outcome.trace.truncated;
}

/** The stored form of a search, or null when it must not be kept. */
export function demandKey(query: string): string | null {
  const key = normalizeQueryText(query);
  if (key.length < DEMAND_QUERY_MIN || key.length > DEMAND_QUERY_MAX) return null;
  if (!/\p{L}{3}/u.test(key)) return null;
  return isSearchQualityRecordable(key) && !isRestrictedText(key) ? key : null;
}

/** Never throws: a search must not fail because its demand could not be written. */
export async function recordProductDemand(
  db: Database,
  query: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<DemandOutcome> {
  try {
    if (!isProductDemandEnabled(env)) return "skipped";
    const key = demandKey(query);
    if (key === null) return "skipped";
    let written = 0;
    await db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL statement_timeout = 1500`);
      const result = await tx.execute(sql`
        INSERT INTO product_demand (query_key)
        SELECT ${key}
         WHERE EXISTS (SELECT 1 FROM product_demand WHERE query_key = ${key})
            OR (SELECT count(*) FROM product_demand
                 WHERE first_requested_at > now() - interval '24 hours') < ${DEMAND_NEW_PER_DAY}
        ON CONFLICT (query_key) DO UPDATE SET
          request_count = product_demand.request_count + 1,
          last_requested_at = now()
      `);
      written = result.rowCount ?? 0;
    });
    return written > 0 ? "recorded" : "skipped";
  } catch (error) {
    // Class only: the query text never reaches the logs.
    console.error(
      "[product-demand] record failed",
      error instanceof Error ? error.name : "unknown",
    );
    return "failed";
  }
}
