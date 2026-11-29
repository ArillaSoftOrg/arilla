import { describe, expect, it } from "vitest";
import { titleHead } from "./title-head.ts";

describe("titleHead (asil ad)", () => {
  it("kutu icerigi ve hediye ifadesi atilir", () => {
    expect(titleHead("Apple iPhone 15 + Kılıf Hediyeli").trim()).toBe("apple iphone 15");
    expect(titleHead("Sony Headphones with Carrying Case")).toBe("sony headphones");
    expect(titleHead("Samsung A15 Kılıflı Paket")).not.toContain("kilif");
  });
  it("katlama: Turkce harfler", () => {
    expect(titleHead("Süpürge Hortumu")).toBe("supurge hortumu");
  });
});
