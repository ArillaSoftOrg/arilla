import { describe, expect, it } from "vitest";
import { parseChatAction, validateAction } from "./actions.ts";
import type { SearchIntent } from "./contract.ts";
import { budgetThreshold, buildFollowUps, type FollowUpItem } from "./follow-ups.ts";

const intent = (extra: Partial<SearchIntent> = {}): SearchIntent => ({
  query: "laptop",
  category: null,
  brand: null,
  excludeBrands: [],
  colors: [],
  size: null,
  priceMin: null,
  priceMax: null,
  attributes: {},
  sort: null,
  ...extra,
});

const items = (tl: number[]): FollowUpItem[] =>
  tl.map((price, i) => ({ productId: i + 1, minPrice: price * 100 }));

const valid = (
  followUps: ReturnType<typeof buildFollowUps>,
  current: SearchIntent,
  ids: number[],
) =>
  followUps.every((f) => {
    // Sunucu ayni sozlesmeyle ayristirir ve dogrular: istemci zarfi aynen kurar.
    const parsed = parseChatAction(f.action);
    if (!parsed) return false;
    return validateAction(
      {
        action: parsed,
        label: f.label,
        source: "deterministic",
        sourceTurnId: "t",
        stateVersion: 3,
      },
      { intent: current, currentStateVersion: 3, snapshotProductIds: new Set(ids) },
    ).ok;
  });

describe("buildFollowUps (plan F3, decision 0246)", () => {
  it("derives a budget band from real card prices with at least three products under it", () => {
    const list = items([12_000, 18_000, 22_000, 25_000, 31_000, 40_000, 55_000, 70_000]);
    expect(budgetThreshold(list)).toBe(31_000);
    const followUps = buildFollowUps(list, intent());
    expect(followUps.map((f) => f.kind)).toEqual(["budget", "cheaper", "compare"]);
    expect(followUps[0]?.label).toBe("31.000 TL altını göster");
    expect(
      valid(
        followUps,
        intent(),
        list.map((i) => i.productId),
      ),
    ).toBe(true);
  });

  it("offers no budget band without enough priced products", () => {
    const list = items([10_000, 20_000, 30_000, 40_000]);
    expect(budgetThreshold(list)).toBeNull();
    expect(buildFollowUps(list, intent()).map((f) => f.kind)).not.toContain("budget");
  });

  it("does not repeat a budget or a cheapest sort the intent already has", () => {
    const list = items([12_000, 18_000, 22_000, 25_000, 31_000, 40_000]);
    const current = intent({ priceMax: 30_000, sort: "cheapest" });
    expect(buildFollowUps(list, current).map((f) => f.kind)).toEqual(["compare"]);
  });

  it("never proposes a band under the intent's minimum price", () => {
    const list = items([12_000, 18_000, 22_000, 25_000, 31_000, 40_000]);
    const current = intent({ priceMin: 35_000 });
    const followUps = buildFollowUps(list, current);
    expect(followUps.map((f) => f.kind)).not.toContain("budget");
    expect(
      valid(
        followUps,
        current,
        list.map((i) => i.productId),
      ),
    ).toBe(true);
  });

  it("relaxes the narrowest filter when there are few results", () => {
    const few = items([12_000, 18_000]);
    const priced = intent({ priceMax: 20_000, colors: ["siyah"] });
    expect(buildFollowUps(few, priced)).toEqual([
      {
        kind: "relax",
        label: "Fiyat sınırını kaldır",
        action: { kind: "remove_filter", field: "price" },
      },
    ]);
    const colored = intent({ colors: ["siyah"] });
    expect(buildFollowUps(few, colored)[0]?.action).toEqual({
      kind: "remove_filter",
      field: "colors",
    });
    expect(valid(buildFollowUps(few, colored), colored, [1, 2])).toBe(true);
    expect(buildFollowUps(few, intent())).toEqual([]);
  });

  it("only compares products from the shown snapshot", () => {
    const list = items([12_000, 18_000, 22_000, 25_000, 31_000, 40_000]);
    const compare = buildFollowUps(list, intent()).find((f) => f.kind === "compare");
    expect(compare?.action).toEqual({ kind: "compare", productIds: [1, 2, 3] });
    expect(valid(compare ? [compare] : [], intent(), [1, 2, 3])).toBe(true);
    expect(valid(compare ? [compare] : [], intent(), [4, 5])).toBe(false);
  });

  it("returns nothing without an intent and never more than four", () => {
    expect(buildFollowUps(items([1, 2, 3]), null)).toEqual([]);
    const many = items(Array.from({ length: 30 }, (_, i) => 1_000 + i * 500));
    expect(buildFollowUps(many, intent()).length).toBeLessThanOrEqual(4);
  });
});
