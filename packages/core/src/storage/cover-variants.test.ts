import { describe, expect, it } from "vitest";
import {
  coverSrcSet,
  coverVariantKey,
  coverVariantKeys,
  coverVariantWidths,
} from "./cover-variants.ts";

const KEY = "trends/t7/0123456789abcdef0123456789abcdef.webp";
const BASE = "https://media.example.test";
const URL = `${BASE}/${KEY}`;
const V = (w: number) => `${BASE}/trends/t7/0123456789abcdef0123456789abcdef-${w}.webp`;

describe("kapak türev anahtarları", () => {
  it("master anahtardan deterministik türer", () => {
    expect(coverVariantKey(KEY, 480)).toBe("trends/t7/0123456789abcdef0123456789abcdef-480.webp");
  });
  it("geçersiz/yabancı anahtar için null", () => {
    expect(coverVariantKey("products/x.webp", 480)).toBeNull();
    expect(coverVariantKey("trends/t7/abc.webp", 480)).toBeNull();
    expect(coverVariantKey("trends/t7/0123456789abcdef0123456789abcdef.avif", 480)).toBeNull();
  });
});

describe("üretilen türev genişlikleri (büyütme/kopya yok)", () => {
  it.each([
    [1600, [480, 960]],
    [1200, [480, 960]],
    [961, [480, 960]],
    [960, [480]], // 960 = master: ayrı türev yok
    [800, [480]], // dikey dar master
    [481, [480]],
    [480, []],
    [300, []],
  ])("master %i px -> %j", (w, expected) => {
    expect(coverVariantWidths(w)).toEqual(expected);
    expect(coverVariantKeys(KEY, w)).toHaveLength(expected.length);
  });
});

describe("coverSrcSet: bildirilen genişlik = gerçek dosya genişliği", () => {
  it("1600 px master: 480w, 960w, 1600w", () => {
    expect(coverSrcSet(URL, KEY, 1600)).toBe(`${V(480)} 480w, ${V(960)} 960w, ${URL} 1600w`);
  });
  it("1200 px master: master kendi genişliğiyle (1200w), 1600w DEĞİL", () => {
    expect(coverSrcSet(URL, KEY, 1200)).toBe(`${V(480)} 480w, ${V(960)} 960w, ${URL} 1200w`);
  });
  it("800 px dikey master: yalnız üretilen 480 türevi + master 800w (960 yok)", () => {
    expect(coverSrcSet(URL, KEY, 800)).toBe(`${V(480)} 480w, ${URL} 800w`);
  });
  it("960 px master: 960w ayrı dosya olarak eklenmez", () => {
    expect(coverSrcSet(URL, KEY, 960)).toBe(`${V(480)} 480w, ${URL} 960w`);
  });
  it("türevsiz küçük master tek src: srcset yok", () => {
    expect(coverSrcSet(URL, KEY, 480)).toBeNull();
    expect(coverSrcSet(URL, KEY, 320)).toBeNull();
  });
  it("genişlik bilinmiyorsa, eski kapak ya da uyumsuz adres: null", () => {
    expect(coverSrcSet(URL, KEY, null)).toBeNull();
    expect(coverSrcSet(URL, KEY, 0)).toBeNull();
    expect(coverSrcSet(URL, KEY, 1200.5)).toBeNull();
    expect(coverSrcSet("https://legacy.example/x.jpg", null, null)).toBeNull();
    expect(coverSrcSet("https://legacy.example/x.jpg", KEY, 1600)).toBeNull();
    expect(coverSrcSet(null, KEY, 1600)).toBeNull();
    expect(coverSrcSet(URL, "bozuk", 1600)).toBeNull();
  });
});
