import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { analyzeQuery } from "./fallback/analyze.ts";
import { parseQueryText } from "./parse-query.ts";
import { textMatch } from "./search-sql.ts";
import { buildTextSlots, candidateCtes, MAIN_SCAN_LIMIT } from "./text-match.ts";

describe("ekran olcu birimi (karar 0305)", () => {
  it("sayidan sonraki inc / inch zorunlu degildir", () => {
    expect(buildTextSlots("55 inç televizyon", [])).toEqual([["55"], ["televizyon"]]);
    expect(buildTextSlots("15.6 inch laptop", [])).toEqual([["15"], ["laptop"]]);
  });

  it("sayisiz 'inc' ve baska birimler korunur", () => {
    expect(buildTextSlots("ince elbise", [])).toEqual([["ince"], ["elbise"]]);
    expect(buildTextSlots("16 gb ram", [])).toEqual([["16"], ["gb"], ["ram"]]);
  });
});

describe("zaman asimi geri dususu taramayi sinirlar", () => {
  const render = (options: Parameters<typeof candidateCtes>[2]) =>
    new PgDialect().sqlToQuery(candidateCtes([["iphone"], ["15"]], {}, options));

  it("yalniz istenince ana urun dali satir tavani alir", () => {
    const pattern = "kilif";
    expect(render({ demotedTitlePattern: pattern }).params).not.toContain(MAIN_SCAN_LIMIT);
    expect(
      render({ demotedTitlePattern: pattern, mainScanLimit: MAIN_SCAN_LIMIT }).params,
    ).toContain(MAIN_SCAN_LIMIT);
  });
});

describe("kural kipinde ana urun tarama tavani her zaman vardir (karar 0305)", () => {
  const params = (mode: string | undefined) => {
    const before = process.env.SEARCH_RULES_MODE;
    if (mode === undefined) delete process.env.SEARCH_RULES_MODE;
    else process.env.SEARCH_RULES_MODE = mode;
    try {
      const query = { ...parseQueryText("iphone 15", []), sort: "balanced" } as never;
      return new PgDialect().sqlToQuery(textMatch(query).ctes).params;
    } finally {
      if (before === undefined) delete process.env.SEARCH_RULES_MODE;
      else process.env.SEARCH_RULES_MODE = before;
    }
  };

  it("kural kipi aciksa tavan, kapaliysa (0197 deseni) yok", () => {
    expect(params("on")).toContain(MAIN_SCAN_LIMIT);
    expect(params("off")).not.toContain(MAIN_SCAN_LIMIT);
  });
});

describe("yedek arama yolu ayni kurallari uygular (karar 0305)", () => {
  const analyze = (text: string) => analyzeQuery(parseQueryText(text, [])).normalized;

  it("ekran birimi sayiyla birlesip zorunlu kelime olmaz", () => {
    expect(analyze("55 inç televizyon")).toBe("55 televizyon");
    expect(analyze("128 gb telefon")).toBe("128gb telefon");
  });

  it("tamlamanin bas ismi sonda kalir", () => {
    expect(analyze("laptop soğutucu")).toBe("laptop sogutucu");
  });
});

describe("size measures are not a model line (decision 0305)", () => {
  const parse = (text: string) => ({
    text,
    unparsed: text,
    text_slots: [] as string[][],
    filters: {},
  });

  it("does not penalise 'Ultra HD' for a screen size query, so provider order decides", async () => {
    const { analyzeQuery } = await import("./fallback/analyze.ts");
    const { gradeItem } = await import("./fallback/grade.ts");
    const tokens = analyzeQuery({
      ...parse("55 inç televizyon"),
      text_slots: [["55"], ["televizyon", "tv"]],
    } as never).tokens;
    expect(tokens.find((t) => t.value === "55")?.size).toBe(true);
    const tv = gradeItem(tokens, {
      title: "Vestel 55U9401 55'' 4K Ultra Hd LED Tv",
      brandName: null,
    });
    const part = gradeItem(tokens, { title: "LED TV Backlight Strip 55 inch", brandName: null });
    expect(tv.score).toBe(part.score);
  });

  it("still penalises a different variant when the query names a model line", async () => {
    const { analyzeQuery } = await import("./fallback/analyze.ts");
    const { gradeItem } = await import("./fallback/grade.ts");
    const tokens = analyzeQuery(parse("iphone 17") as never).tokens;
    const plain = gradeItem(tokens, { title: "Apple iPhone 17 256 GB", brandName: null });
    const pro = gradeItem(tokens, { title: "Apple iPhone 17 Pro Max 256 GB", brandName: null });
    expect(pro.score).toBeLessThan(plain.score);
  });
});
