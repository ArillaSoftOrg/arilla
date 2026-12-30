import { describe, expect, it } from "vitest";
import type { SeoDiagnostics } from "../admin/seo.ts";
import type { AdminStat } from "../admin/stat-snapshot.ts";
import { nonEmptyShards } from "./sitemap-shards.ts";

const now = new Date("2026-12-31T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

function ready(
  overrides: Partial<Pick<SeoDiagnostics, "sitemap" | "sitemapCarriedFrom">> = {},
  ageMs = DAY,
): AdminStat<SeoDiagnostics> {
  const sitemap = {
    maxProductId: 200_000,
    shardSize: 50_000,
    shardCount: 4,
    shards: [
      { shard: 4, eligible: 7 },
      { shard: 2, eligible: 1 },
      { shard: 3, eligible: 0 },
    ],
    eligibleTotal: 8,
  };
  return {
    state: "ready",
    computedAt: new Date(now.getTime() - ageMs),
    data: { sitemap, ...overrides } as SeoDiagnostics,
  };
}

describe("nonEmptyShards", () => {
  it("lists only shards with eligible products, in order", () => {
    expect(nonEmptyShards(ready(), now)).toEqual([2, 4]);
  });

  it("has no answer when the count is missing, unreadable or failed", () => {
    expect(nonEmptyShards({ state: "missing" }, now)).toBeNull();
    expect(nonEmptyShards({ state: "error" }, now)).toBeNull();
    expect(nonEmptyShards(ready({ sitemap: null }), now)).toBeNull();
  });

  it("ignores a count older than a week, including one carried from an earlier run", () => {
    expect(nonEmptyShards(ready({}, 7 * DAY), now)).toEqual([2, 4]);
    expect(nonEmptyShards(ready({}, 8 * DAY), now)).toBeNull();
    const carried = { sitemapCarriedFrom: new Date(now.getTime() - 8 * DAY).toISOString() };
    expect(nonEmptyShards(ready(carried), now)).toBeNull();
  });

  it("ignores a count made with another shard size", () => {
    const base = ready();
    if (base.state !== "ready" || !base.data.sitemap) throw new Error("fixture");
    const sitemap = { ...base.data.sitemap, shardSize: 10_000 };
    expect(nonEmptyShards(ready({ sitemap }), now)).toBeNull();
  });
});
