import { describe, expect, it } from "vitest";
import { alertReferencePriceKurus, parseTargetPrice, targetPriceProblem } from "./target-price.ts";

describe("parseTargetPrice (karar 0369)", () => {
  it.each([
    ["1299", 129_900],
    ["1.299", 129_900],
    ["1299,9", 129_990],
    ["1.299,90", 129_990],
    [" 250 TL ", 25_000],
  ])("%s", (text, kurus) => {
    expect(parseTargetPrice(text)).toBe(kurus);
  });

  it.each(["", "0", "-5", "12.5", "12.50", "1,234", "1,2,3", "1e3", "abc", "99999999999999999"])(
    "rejects %j",
    (text) => {
      expect(parseTargetPrice(text)).toBeNull();
    },
  );
});

describe("targetPriceProblem", () => {
  it("accepts only a positive integer strictly below the current price", () => {
    expect(targetPriceProblem(9_999, 10_000)).toBeNull();
    expect(targetPriceProblem(10_000, 10_000)).toBe("not_below_current");
    expect(targetPriceProblem(10_001, 10_000)).toBe("not_below_current");
    expect(targetPriceProblem(9_999, null)).toBe("price_unknown");
    for (const bad of [0, -1, 10.5, Number.NaN, Number.POSITIVE_INFINITY, "500", null, undefined]) {
      expect(targetPriceProblem(bad, 10_000)).toBe("invalid");
    }
  });
});

describe("alertReferencePriceKurus", () => {
  const offer = (currentPrice: number, inStock: boolean, stockUnknown = false) => ({
    currentPrice,
    inStock,
    stockUnknown,
  });

  it("takes the lowest price that is not known to be out of stock", () => {
    expect(alertReferencePriceKurus([offer(100, false), offer(300, true), offer(200, true)])).toBe(
      200,
    );
    expect(alertReferencePriceKurus([offer(150, false, true), offer(300, true)])).toBe(150);
  });

  it("is unknown without such an offer", () => {
    expect(alertReferencePriceKurus([])).toBeNull();
    expect(alertReferencePriceKurus([offer(100, false)])).toBeNull();
    expect(alertReferencePriceKurus([offer(0, true)])).toBeNull();
  });
});
