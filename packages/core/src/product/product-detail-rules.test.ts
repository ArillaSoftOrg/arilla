import { describe, expect, it } from "vitest";
import { unverifiedSighting } from "./price-history-view.ts";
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

describe("compareSizeNorm", () => {
  const sorted = (sizes: string[]) => [...sizes].sort(compareSizeNorm);

  it("orders letter sizes by size, not alphabetically", () => {
    expect(sorted(["l", "m", "s", "xl", "xs"])).toEqual(["xs", "s", "m", "l", "xl"]);
  });

  it("orders numbers numerically", () => {
    expect(sorted(["110", "38", "9"])).toEqual(["9", "38", "110"]);
  });
});
