import { describe, expect, it } from "vitest";
import { PAIR_CASES, type PairCase } from "./cases.ts";
import { leakageAtK, pairReport, percentile, precisionAtK, recallAtK } from "./metrics.ts";

const c = (id: string, intent: PairCase["intent"], expected: PairCase["expected"]): PairCase => ({
  id,
  query: "q",
  title: "t",
  lang: "tr",
  intent,
  expected,
  tags: ["plain"],
});

describe("negatif eslesme metrikleri", () => {
  it("cift raporu: sizinti, yanlis asagi itme, yanlis eleme, istenen kayip", () => {
    const cases = [
      c("a", "main", "demote"),
      c("b", "main", "exclude"),
      c("m", "main", "main"),
      c("r", "accessory", "main"),
    ];
    const report = pairReport(cases, [
      { id: "a", predicted: "main" },
      { id: "b", predicted: "exclude" },
      { id: "m", predicted: "exclude" },
      { id: "r", predicted: "demote" },
    ]);
    expect(report.leakage).toBe(0.5);
    expect(report.falseDemotion).toBe(1);
    expect(report.falseExclusion).toBeCloseTo(1 / 3);
    expect(report.requestedLoss).toBe(1);
    expect(report.failures).toEqual(["a", "m", "r"]);
  });

  it("eksik tahmin hatadir", () => {
    expect(() => pairReport([c("a", "main", "main")], [])).toThrow(/tahmin yok/);
  });

  it("sirali liste metrikleri", () => {
    const ranked = [1, 2, 3, 4, 5];
    expect(precisionAtK(ranked, new Set([1, 3, 9]), 5)).toBe(0.4);
    expect(recallAtK(ranked, new Set([1, 3, 9]), 5)).toBeCloseTo(2 / 3);
    expect(leakageAtK(ranked, new Set([4, 5]), 5)).toBe(0.4);
    expect(leakageAtK([], new Set([1]), 10)).toBe(0);
    expect(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 95)).toBe(100);
    expect(percentile([5, 1, 3], 50)).toBe(3);
  });

  it("veri seti: benzersiz kimlik, aksesuar niyetinde exclude yok", () => {
    const ids = PAIR_CASES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(PAIR_CASES.length).toBeGreaterThanOrEqual(90);
    for (const p of PAIR_CASES) {
      expect(p.query.trim()).not.toBe("");
      expect(p.title.trim()).not.toBe("");
      if (p.intent === "accessory") expect(p.expected).toBe("main");
    }
    for (const lang of ["tr", "en", "de"] as const) {
      expect(PAIR_CASES.some((p) => p.lang === lang)).toBe(true);
    }
  });
});
