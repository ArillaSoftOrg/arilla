import { describe, expect, it } from "vitest";
import { pageViewKey } from "./measurement.ts";

const O = "https://manicepte.test";
const key = (path: string) => pageViewKey(`${O}${path}`, O);
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("pageViewKey", () => {
  it("separates real pages", () => {
    const keys = [key("/"), key("/?q=mont"), key(`/?s=${A}`), key(`/?s=${B}`), key("/trendler")];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("ignores query text, sorting, filters and campaign parameters", () => {
    expect(key("/?q=mont")).toBe(key("/?q=ayakkabi&sirala=fiyat"));
    expect(key("/?q=mont&g=1")).toBe(key("/?q=mont&g=1&n=a"));
    expect(key(`/?s=${A}`)).toBe(key(`/?s=${A}&sirala=fiyat&ac=1`));
    expect(key("/kesfet")).toBe(key("/kesfet?kategori=x"));
    expect(key("/")).toBe(key("/?utm_source=x&gclid=y"));
  });

  it("is null on unmeasured paths", () => {
    expect(key("/yonetim")).toBeNull();
  });
});
