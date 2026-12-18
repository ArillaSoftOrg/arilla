import { describe, expect, it } from "vitest";
import { coverSrcSet, coverVariantKey, coverVariantKeys } from "./cover-variants.ts";

const KEY = "trends/t7/0123456789abcdef0123456789abcdef.webp";
const URL = `https://media.example.test/${KEY}`;

describe("kapak türev anahtarları", () => {
  it("master anahtardan deterministik türer", () => {
    expect(coverVariantKey(KEY, 480)).toBe("trends/t7/0123456789abcdef0123456789abcdef-480.webp");
    expect(coverVariantKeys(KEY)).toHaveLength(2);
  });
  it("geçersiz/yabancı anahtar için null", () => {
    expect(coverVariantKey("products/x.webp", 480)).toBeNull();
    expect(coverVariantKey("trends/t7/abc.webp", 480)).toBeNull();
    expect(coverVariantKey("trends/t7/0123456789abcdef0123456789abcdef.avif", 480)).toBeNull();
  });
});

describe("coverSrcSet", () => {
  it("480w + 960w + master (1600w)", () => {
    expect(coverSrcSet(URL, KEY)).toBe(
      "https://media.example.test/trends/t7/0123456789abcdef0123456789abcdef-480.webp 480w, " +
        "https://media.example.test/trends/t7/0123456789abcdef0123456789abcdef-960.webp 960w, " +
        `${URL} 1600w`,
    );
  });
  it("eski kapak ya da uyumsuz adres tek adresle kalır (null)", () => {
    expect(coverSrcSet("https://legacy.example/x.jpg", null)).toBeNull();
    expect(coverSrcSet("https://legacy.example/x.jpg", KEY)).toBeNull();
    expect(coverSrcSet(null, KEY)).toBeNull();
    expect(coverSrcSet(URL, "bozuk")).toBeNull();
  });
});
