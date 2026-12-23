import { describe, expect, it } from "vitest";
import type { ClarifyQuestion } from "../chat/contract.ts";
import { amountsIn, budgetTrust, isSaneBudgetQuestion } from "./options.ts";
import type { FacetProfileView } from "./policy.ts";

const profile = (over: Partial<FacetProfileView> = {}): FacetProfileView => ({
  productCount: 10_000,
  priceP10: 30_000,
  priceP25: 120_000,
  priceP50: 450_000,
  priceP75: 1_480_000,
  priceP90: 3_500_000,
  topBrands: [],
  brandFill: 0,
  attributes: {},
  ...over,
});

const budget = (...labels: string[]): ClarifyQuestion => ({
  id: "b",
  title: "Bütçe?",
  options: labels.map((label, i) => ({
    label,
    value: String(i),
    ...(/fark etmez/i.test(label) ? { any: true as const } : {}),
  })),
  allowCustomAnswer: true,
  skippable: true,
  facet: "budget",
});

describe("budgetTrust", () => {
  it("trusts a well-spread, sufficiently large profile", () => {
    expect(budgetTrust(profile())).toEqual({ trusted: true, reason: "ok" });
  });
  it("rejects missing, small, narrow and extreme profiles", () => {
    expect(budgetTrust(profile({ priceP10: null })).reason).toBe("no_prices");
    expect(budgetTrust(profile({ productCount: 100 })).reason).toBe("small_sample");
    expect(budgetTrust(profile({ priceP90: 60_000 })).reason).toBe("narrow_spread");
    expect(budgetTrust(profile({ priceP10: 1000, priceP90: 1_000_000 })).reason).toBe(
      "extreme_spread",
    );
  });
});

describe("amountsIn", () => {
  it("reads Turkish amounts", () => {
    expect(amountsIn("20.000 TL altı")).toEqual([20000]);
    expect(amountsIn("20.000 - 40.000 TL")).toEqual([20000, 40000]);
    expect(amountsIn("20 bin - 40 bin")).toEqual([20000, 40000]);
    expect(amountsIn("1,5 milyon üstü")).toEqual([1_500_000]);
    expect(amountsIn("fark etmez")).toEqual([]);
  });
});

describe("isSaneBudgetQuestion", () => {
  it("accepts ascending TL bands, ignoring the 'any' option", () => {
    expect(
      isSaneBudgetQuestion(
        budget("20.000 TL altı", "20.000 - 40.000 TL", "40.000 TL üstü", "Fark etmez"),
      ),
    ).toBe(true);
  });
  it("rejects bands without amounts, out of order, or too few", () => {
    expect(isSaneBudgetQuestion(budget("Ucuz", "Orta", "Pahalı"))).toBe(false);
    expect(isSaneBudgetQuestion(budget("40.000 TL", "20.000 TL", "60.000 TL"))).toBe(false);
    expect(isSaneBudgetQuestion(budget("10.000 TL", "20.000 TL"))).toBe(false);
    expect(isSaneBudgetQuestion(budget("10.000 TL", "10.500 TL", "11.000 TL"))).toBe(false);
  });
});
