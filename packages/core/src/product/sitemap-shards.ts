/**
 * Which product sitemap files are worth listing in the index (docs/sitemap.md "Parçalama kuralları").
 * Counting eligible products scans the catalogue, so the request path only reads the result of the
 * daily batch (`seo` snapshot, decision 0368).
 */
import type { Database } from "@arilla/db";
import type { SeoDiagnostics } from "../admin/seo.ts";
import { type AdminStat, readAdminStat } from "../admin/stat-snapshot.ts";
import { SITEMAP_PRODUCT_SHARD_SIZE } from "./sitemap-eligibility.ts";

/** An older count would keep hiding files that have filled up since. */
const MAX_COUNT_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Shard numbers with at least one eligible product; `null` when there is no usable count. */
export function nonEmptyShards(stat: AdminStat<SeoDiagnostics>, now: Date): number[] | null {
  if (stat.state !== "ready") return null;
  const { sitemap, sitemapCarriedFrom } = stat.data;
  if (!sitemap || sitemap.shardSize !== SITEMAP_PRODUCT_SHARD_SIZE) return null;
  const countedAt = sitemapCarriedFrom ? new Date(sitemapCarriedFrom) : stat.computedAt;
  // Written so that an unreadable date also counts as "too old".
  if (!(now.getTime() - countedAt.getTime() <= MAX_COUNT_AGE_MS)) return null;
  return sitemap.shards
    .filter((row) => row.eligible > 0)
    .map((row) => row.shard)
    .sort((a, b) => a - b);
}

export async function readNonEmptySitemapShards(db: Database): Promise<number[] | null> {
  return nonEmptyShards(await readAdminStat<SeoDiagnostics>(db, "seo"), new Date());
}
