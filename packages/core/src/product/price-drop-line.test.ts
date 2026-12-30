import { describe, expect, it } from "vitest";
import { priceDropLine } from "./price-drop-line.ts";

describe("priceDropLine (karar 0366)", () => {
  it("states the number of price drops, never a number of cheaper periods", () => {
    expect(priceDropLine(2, 1)).toBe("Son 90 günde fiyat 2 kez düştü");
    expect(priceDropLine(23, 2)).toBe("Son 90 günde bir mağazada fiyat 23 kez düştü");
    expect(priceDropLine(2, 1)).not.toContain("daha uygun");
  });

  it("says nothing without a drop", () => {
    expect(priceDropLine(0, 1)).toBeNull();
    expect(priceDropLine(null, 3)).toBeNull();
  });
});
