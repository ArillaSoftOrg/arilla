import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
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
