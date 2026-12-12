import { describe, expect, it } from "vitest";
import { compactTileCount, overlaysFor } from "./chat-compact-results.ts";

describe("kompakt sonuç grubu (karar 0291)", () => {
  it("38 ürün: masaüstünde 16. hücre +23, tablette 12. +27, mobilde 8. +31", () => {
    expect(overlaysFor(15, 38)).toEqual([{ capacity: 16, hidden: 23 }]);
    expect(overlaysFor(11, 38)).toEqual([{ capacity: 12, hidden: 27 }]);
    expect(overlaysFor(7, 38)).toEqual([{ capacity: 8, hidden: 31 }]);
  });
  it("kapasiteyi aşmayan sonuçta kaplama yok", () => {
    expect(overlaysFor(7, 8)).toEqual([]);
    expect(overlaysFor(15, 16)).toEqual([]);
    expect(overlaysFor(0, 1)).toEqual([]);
  });
  it("9 ürün: yalnızca mobilde son hücre +2", () => {
    expect(overlaysFor(7, 9)).toEqual([{ capacity: 8, hidden: 2 }]);
    expect(overlaysFor(11, 9)).toEqual([]);
  });
  it("en fazla 16 hücre çizilir", () => {
    expect(compactTileCount(1)).toBe(1);
    expect(compactTileCount(2)).toBe(2);
    expect(compactTileCount(100)).toBe(16);
  });
});
