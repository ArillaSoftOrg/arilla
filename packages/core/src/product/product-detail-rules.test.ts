import { describe, expect, it } from "vitest";
import { supportsLowestClaim, unverifiedSighting } from "./price-history-view.ts";
import { compareSizeNorm } from "./size-order.ts";

const points = [
  { date: "2026-12-01", priceMinor: 100 },
  { date: "2026-12-20", priceMinor: 90 },
];

describe("unverifiedSighting (decision 0372)", () => {
  it("is null while the last observation is within the existing staleness limit", () => {
    expect(unverifiedSighting(points, "2026-12-23")).toBeNull();
  });

  it("returns the last observation day once the price is stale", () => {
    expect(unverifiedSighting(points, "2026-12-24")).toEqual({ observedOn: "2026-12-20" });
  });

  it("follows the source's not-current flag, with or without observations", () => {
    expect(unverifiedSighting(points, "2026-12-20", true)).toEqual({ observedOn: "2026-12-20" });
    expect(unverifiedSighting([], "2026-12-20", true)).toEqual({ observedOn: null });
    expect(unverifiedSighting([], "2026-12-20")).toBeNull();
  });
});

describe("supportsLowestClaim (decision 0372)", () => {
  const today = "2026-12-30";
  const covering = [
    { date: "2026-10-01", priceMinor: 120 },
    { date: "2026-12-29", priceMinor: 100 },
  ];

  it("holds only when the price is at or below every observation of a covered window", () => {
    expect(supportsLowestClaim(covering, 100, today)).toBe(true);
    expect(supportsLowestClaim(covering, 110, today)).toBe(false);
  });

  it("makes no claim when history is shorter than the window", () => {
    expect(supportsLowestClaim(covering.slice(1), 100, today)).toBe(false);
  });

  it("makes no claim for an unverified price", () => {
    const stale = [covering[0], { date: "2026-12-01", priceMinor: 100 }] as typeof covering;
    expect(supportsLowestClaim(stale, 100, today)).toBe(false);
  });

  it("ignores observations older than the window", () => {
    const older = [{ date: "2026-01-01", priceMinor: 10 }, ...covering];
    expect(supportsLowestClaim(older, 100, today)).toBe(true);
  });
});

describe("compareSizeNorm", () => {
  const sorted = (sizes: string[]) => [...sizes].sort(compareSizeNorm);

  it("orders letter sizes by size, not alphabetically", () => {
    expect(sorted(["l", "m", "s", "xl", "xs"])).toEqual(["xs", "s", "m", "l", "xl"]);
  });

  it("orders numbers numerically", () => {
    expect(sorted(["110", "38", "9"])).toEqual(["9", "38", "110"]);
  });
});
