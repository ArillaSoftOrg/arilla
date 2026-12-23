import { describe, expect, it } from "vitest";
import { relativeTimeLabel } from "./relative-time.ts";

const NOW = Date.parse("2026-12-11T12:00:00Z");

describe("relativeTimeLabel", () => {
  it("dakika, saat ve gün için Türkçe göreli metin verir", () => {
    expect(relativeTimeLabel("2026-12-11T11:55:00Z", NOW)).toBe("5 dakika önce");
    expect(relativeTimeLabel("2026-12-11T09:00:00Z", NOW)).toBe("3 saat önce");
    expect(relativeTimeLabel("2026-12-10T12:00:00Z", NOW)).toBe("dün");
    expect(relativeTimeLabel("2026-12-09T12:00:00Z", NOW)).toBe("2 gün önce");
    expect(relativeTimeLabel("2026-12-08T12:00:00Z", NOW)).toBe("3 gün önce");
  });
  it("bir haftadan eskiyi kısa tarihle gösterir", () => {
    expect(relativeTimeLabel("2026-11-20T12:00:00Z", NOW)).toMatch(/20 Kas/);
  });
  it("geçersiz tarihte boş döner", () => {
    expect(relativeTimeLabel("x", NOW)).toBe("");
  });
});
