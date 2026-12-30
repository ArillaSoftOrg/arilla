import { describe, expect, it } from "vitest";
import { buildUrlSetXml } from "./sitemap-xml.ts";

describe("buildUrlSetXml", () => {
  it("önbellekten metin olarak dönen tarihte de aynı çıktıyı üretir", () => {
    const entry = {
      loc: "https://example.com/urun/a",
      lastModified: new Date("2026-12-30T10:00:00.000Z"),
    };
    const cached = JSON.parse(JSON.stringify(entry)) as { loc: string; lastModified: string };
    const xml = buildUrlSetXml([entry]);
    expect(xml).toContain("<lastmod>2026-12-30T10:00:00.000Z</lastmod>");
    expect(buildUrlSetXml([cached])).toBe(xml);
  });

  it("tarih yoksa lastmod yazmaz", () => {
    expect(buildUrlSetXml([{ loc: "https://example.com/" }])).not.toContain("lastmod");
  });
});
