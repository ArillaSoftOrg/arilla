import { describe, expect, it } from "vitest";
import { linkResearchSubject } from "./link-research.ts";

describe("link araştırması konusu (karar 0355)", () => {
  it("marka başlıkta yoksa eklenir, varsa yinelenmez", () => {
    expect(linkResearchSubject("Court Vision Low", "Nike")).toBe("Nike Court Vision Low");
    expect(linkResearchSubject("Nike Court Vision", "Nike")).toBe("Nike Court Vision");
  });

  it("uzun başlık sözcük sınırında kısalır", () => {
    const out = linkResearchSubject("ayakkabı ".repeat(30), null) as string;
    expect(out.length).toBeLessThanOrEqual(100);
    expect(out.endsWith("ayakkabı")).toBe(true);
  });

  it("başlık yoksa araştırma yok", () => {
    expect(linkResearchSubject(null, "Nike")).toBeNull();
  });
});
