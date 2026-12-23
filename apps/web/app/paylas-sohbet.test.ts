import { describe, expect, it } from "vitest";
import robots from "./robots.ts";
import { CHAT_SHARE_COPY } from "./sohbet/share-copy.ts";

describe("paylasilan sohbet (karar 0256)", () => {
  it("robots.txt paylasim yollarini taramaya kapatir", () => {
    const disallow = [robots().rules].flat().flatMap((rule) => [rule?.disallow ?? []].flat());
    expect(disallow).toContain("/paylas/");
  });

  it("arayuz metni ALL CAPS degil ve yasakli kelime icermez", () => {
    for (const text of Object.values(CHAT_SHARE_COPY)) {
      expect(text).not.toBe(text.toLocaleUpperCase("tr-TR"));
      expect(text.toLocaleLowerCase("tr-TR")).not.toMatch(/satın al|dupe|ucuz/);
    }
  });

  it("kapali bayrakla sayfa 404 verir (anahtar gecerli olsa bile)", async () => {
    const original = process.env.CHAT_SHARE_ENABLED;
    process.env.CHAT_SHARE_ENABLED = "false";
    try {
      const { default: Page } = await import("./paylas/sohbet/[token]/page.tsx");
      await expect(Page({ params: Promise.resolve({ token: "A".repeat(22) }) })).rejects.toThrow(
        /NEXT_HTTP_ERROR_FALLBACK|NOT_FOUND/,
      );
    } finally {
      if (original === undefined) delete process.env.CHAT_SHARE_ENABLED;
      else process.env.CHAT_SHARE_ENABLED = original;
    }
  });
});
