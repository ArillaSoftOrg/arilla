/** Arama kalite kapisi: derecelendirilmis uygunluk, set kapsami ve kategori bazli gerileme. */
import { describe, expect, it } from "vitest";
import {
  BENCHMARK_CATEGORIES,
  BENCHMARK_CLASSES,
  type BenchmarkCategory,
  type BenchmarkQuery,
  compileJudge,
  splitForQuery,
} from "./judge.ts";
import { BENCHMARK_QUERIES } from "./queries.ts";
import {
  BENCHMARK_FORMAT,
  type BenchmarkRow,
  type BenchmarkRun,
  qualityGate,
  summarizeRun,
} from "./report.ts";

const byText = (text: string) =>
  BENCHMARK_QUERIES.find((query) => query.q === text) as BenchmarkQuery;

describe("sorgu seti kapsami", () => {
  it("en az 500 sorgu; her kategori ve sorgu turu dolu; dort bolum de var", () => {
    expect(BENCHMARK_QUERIES.length).toBeGreaterThanOrEqual(500);
    for (const category of BENCHMARK_CATEGORIES) {
      expect(BENCHMARK_QUERIES.some((q) => q.category === category)).toBe(true);
    }
    for (const cls of BENCHMARK_CLASSES) {
      expect(BENCHMARK_QUERIES.some((q) => q.class === cls)).toBe(true);
    }
    const splits = new Set(BENCHMARK_QUERIES.map(splitForQuery));
    expect([...splits].sort()).toEqual(["dev", "holdout", "regression", "validation"]);
  });

  it("tek kategori sete hakim degil; elektronik disi cogunlukta", () => {
    const electronics = BENCHMARK_QUERIES.filter((q) => q.category === "elektronik").length;
    expect(electronics / BENCHMARK_QUERIES.length).toBeLessThan(0.4);
  });
});

describe("derecelendirilmis uygunluk", () => {
  it("telefonda tuslu telefon ikincil niyet, kilif ilgisiz", () => {
    const judge = compileJudge(byText("akıllı telefon"));
    expect(judge({ title: "Samsung Galaxy A55 256GB Akıllı Telefon" }).tier).toBe("primary");
    expect(judge({ title: "Nokia 105 Tuşlu Cep Telefonu" }).tier).toBe("secondary");
    expect(judge({ title: "iPhone 15 Silikon Kılıf" }).tier).toBe("irrelevant");
  });

  it("kullanici tuslu telefonu acikca isterse o birincildir", () => {
    const judge = compileJudge(byText("tuşlu telefon"));
    expect(judge({ title: "Nokia 105 Tuşlu Cep Telefonu" }).tier).toBe("primary");
  });

  it("dislanan marka sart ihlalidir", () => {
    const judge = compileJudge(byText("philips olmayan siyah kulaklık"));
    expect(judge({ title: "Philips Siyah Kulaklık" })).toMatchObject({
      excluded: true,
      grade: 0,
    });
  });
});

const row = (
  id: string,
  category: BenchmarkCategory,
  primary: number,
  split: BenchmarkRow["split"] = "dev",
): BenchmarkRow => ({
  id,
  class: "short",
  category,
  split,
  absent: false,
  path: "chat",
  round: 1,
  ms: 10,
  cards: Array.from({ length: 10 }, (_, i) => ({
    productId: i + 1,
    grade: i < primary ? 2 : 0,
    typeOk: i < primary,
    leak: i >= primary,
    tier: i < primary ? "primary" : "irrelevant",
    title: `${id} ${i}`,
  })),
});

const run = (rows: BenchmarkRow[]): BenchmarkRun => ({
  meta: {
    format: BENCHMARK_FORMAT,
    createdAt: "2026-12-14T00:00:00Z",
    codeRef: "test",
    flags: {},
    dataset: { name: "t", queries: rows.length, sha256: "x" },
    rounds: 1,
    pageSize: { home: 50, chat: 30 },
    catalog: { publishedProducts: null },
  },
  rows,
});

describe("kalite kapisi", () => {
  const base = run([row("a", "moda", 5), row("b", "elektronik", 5), row("c", "elektronik", 5)]);

  it("ayni sonuc gecer", () => {
    expect(qualityGate(base, base)).toEqual([]);
  });

  it("genel ortalama iyilesse bile tek kategori gerilemesi basarisiz", () => {
    const next = run([row("a", "moda", 1), row("b", "elektronik", 10), row("c", "elektronik", 10)]);
    expect(summarizeRun(next).chat?.all.p10).toBeGreaterThan(summarizeRun(base).chat?.all.p10 ?? 1);
    const failures = qualityGate(base, next);
    expect(failures.some((f) => f.scope === "moda" && f.metric === "p10")).toBe(true);
  });

  it("dogrulanmis eski hata sorgusunda tek kartlik gerileme bile basarisiz", () => {
    const before = run([row("bug", "elektronik", 10, "regression"), row("a", "elektronik", 5)]);
    const after = run([row("bug", "elektronik", 9, "regression"), row("a", "elektronik", 10)]);
    expect(qualityGate(before, after).some((f) => f.scope === "bug")).toBe(true);
  });
});
