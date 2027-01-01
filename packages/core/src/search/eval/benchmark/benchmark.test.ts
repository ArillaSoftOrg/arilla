import { describe, expect, it } from "vitest";
import {
  BENCHMARK_CLASSES,
  type BenchmarkQuery,
  compileJudge,
  filterSatisfied,
  hasExplicitFilter,
  splitOf,
} from "./judge.ts";
import { BENCHMARK_QUERIES } from "./queries.ts";
import {
  BENCHMARK_FORMAT,
  type BenchmarkRow,
  type BenchmarkRun,
  compareBenchmarks,
  percentileOf,
  relevantPool,
  rowMetrics,
  summarizeRun,
  summarizeStages,
} from "./report.ts";

const judgeOf = (id: string) => {
  const query = BENCHMARK_QUERIES.find((entry) => entry.id === id) as BenchmarkQuery;
  return compileJudge(query);
};

describe("benchmark sorgu seti", () => {
  it("kimlikler tekil, desenler derlenir, her sinif dolu", () => {
    const ids = BENCHMARK_QUERIES.map((query) => query.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const query of BENCHMARK_QUERIES) {
      for (const pattern of [query.type, query.leak, ...(query.rel ?? [])]) {
        if (pattern) expect(() => new RegExp(pattern, "i")).not.toThrow();
      }
      expect(query.absent || query.type || (query.rel?.length ?? 0) > 0).toBeTruthy();
    }
    for (const cls of BENCHMARK_CLASSES) {
      expect(BENCHMARK_QUERIES.some((query) => query.class === cls)).toBe(true);
    }
    expect(BENCHMARK_QUERIES.length).toBeGreaterThanOrEqual(150);
  });

  it("holdout kararli ve yaklasik %20", () => {
    expect(splitOf("short-laptop")).toBe(splitOf("short-laptop"));
    const holdout = BENCHMARK_QUERIES.filter((query) => splitOf(query.id) === "holdout").length;
    const ratio = holdout / BENCHMARK_QUERIES.length;
    expect(ratio).toBeGreaterThan(0.1);
    expect(ratio).toBeLessThan(0.32);
  });
});

describe("compileJudge", () => {
  it("gercek laptop ilgili, parca ve canta sizinti", () => {
    const judge = judgeOf("short-laptop");
    expect(
      judge({ title: 'Lenovo Ideapad Slim 3 I7-13620H 24 GB 1TB SSD 16" Dizüstü Bilgisayar' })
        .grade,
    ).toBe(2);
    expect(judge({ title: "HP Omen 16 RTX5070 Gaming Laptop with backlit keyboard" }).grade).toBe(
      2,
    );
    expect(judge({ title: "360PCS Laptop Screw Kit For Laptop Base Cover" })).toMatchObject({
      grade: 0,
      leak: true,
    });
    expect(judge({ title: "Laptop LCD Screen Hinges Set For Lenovo IdeaPad" }).leak).toBe(true);
    expect(judge({ title: "Hatsune Miku Backpack Laptop Canvas Bags" }).leak).toBe(true);
    expect(judge({ title: "Coffee Pod Organizer Stand" })).toMatchObject({
      grade: 0,
      typeOk: false,
    });
  });

  it("bilgisayar: ekran karti gercek urunu sizinti yapmaz, ECU karti yapar", () => {
    const judge = judgeOf("short-bilgisayar");
    expect(
      judge({
        title:
          "Zeiron FX60 i5 3470 16GB 512GB SSD 4GB GT740 Ekran Kartı Oyuncu Masaüstü Bilgisayar",
      }).grade,
    ).toBe(2);
    expect(judge({ title: "58 Pin EDC16 Engine Computer Board ECU Plug Connector" }).typeOk).toBe(
      false,
    );
  });

  it("HB ozellik basliklari laptoptur; parca ve masaustu degildir (9 Ara taban hakem hatasi)", () => {
    const laptop = judgeOf("short-laptop");
    for (const title of [
      'Monster Abra A5 V21.6.4 Intel Core i5 13420H 16 GB RAM 1 TB SSD 4 GB RTX 3050 FreeDOS 15,6" 144 Hz Oyun Bilgisayarı',
      'Lenovo IdeaPad Slim 3 83K1004ETR i5 13420H 8GB 512GB SSD 15.3" WUXGA (1920x1200) FreeDOS Notebook',
      'ASUS Vivobook 15 X1504MA-BQ784/ Intel WCL Core™ 5 İşlemci/ 8 GB Ram/ 512 GB SSD/ 15.6"/ Freedos Lapt',
      'Casper Excalibur G870 Series 2 Intel Core 7-240H 32GB 1TB 8GB RTX5060 165HZ 15.6" W11H',
      'Lenovo Ideapad Slim 3 Intel Core I7-13620H 16GB 1tb SSD 16" Taşınabilir Bilgisayar Csrtech Çantalı',
    ]) {
      expect(laptop({ title }).grade, title).toBe(2);
    }
    expect(laptop({ title: "Lenovo Ideapad G580 Alt Kasa" }).leak).toBe(true);
    expect(laptop({ title: "Laptop CPU GPU Fan For ASUS ROG Zephyrus G14 GA403 DC12V" }).leak).toBe(
      true,
    );
    expect(
      laptop({
        title: "ASUS A27 Intel Ultra 7 270k Plus 32GB 512 GB SSD Freedos Masaüstü Bilgisyar",
      }).typeOk,
    ).toBe(false);
    expect(laptop({ title: "Women Leather Tote Bag Large Capacity" }).typeOk).toBe(false);

    const pc = judgeOf("short-bilgisayar");
    expect(
      pc({ title: "ASUS A27 Intel Ultra 7 270k Plus 32GB 512 GB SSD Freedos Masaüstü Bilgisyar" })
        .grade,
    ).toBe(2);
  });

  it("niteleyici eksikse kademe 1", () => {
    const judge = judgeOf("long-spor-kulaklik");
    expect(judge({ title: "JBL Tune 520BT Kablosuz Kulaklık" }).grade).toBe(2);
    expect(judge({ title: "Kablolu Kulak İçi Kulaklık 3.5mm" }).grade).toBe(1);
    expect(judge({ title: "Kulaklık Kılıfı Silikon" }).leak).toBe(true);
  });

  it("aksesuar isteyen sorguda aksesuar ilgilidir", () => {
    const judge = judgeOf("acc-laptop-canta");
    expect(judge({ title: "15.6 inç Laptop Çantası Su Geçirmez" }).grade).toBe(2);
  });

  it("canta sorgusunda bilgisayar paketi sizintidir, canta degil", () => {
    for (const id of ["acc-laptop-canta", "acc-laptop-bag"]) {
      const judge = judgeOf(id);
      for (const title of [
        'Dell Pro 15 Intel Core 3 100U 16GB 512GB SSD 15.6" Dizüstü Bilgisayar & Çanta',
        "MSI Cyborg 15 i7 13620H 16GB 512GB SSD RTX4050 Gaming Laptop",
        "Dizüstü Bilgisayar + Çanta",
      ]) {
        expect(judge({ title })).toMatchObject({ grade: 0, leak: true });
      }
      expect(judge({ title: "Women Laptop Backpack with USB Charging Port Bag" }).grade).toBe(2);
      expect(judge({ title: "Laptop & Tablet Çantası 15.6 inç" }).grade).toBe(2);
    }
  });

  it("absent sorgu hicbir karti ilgili saymaz", () => {
    expect(judgeOf("absent-qzx")({ title: "anything" }).grade).toBe(0);
  });
});

const card = (productId: number, grade: 0 | 1 | 2, leak = false) => ({
  productId,
  grade,
  typeOk: grade > 0,
  leak,
});

const row = (over: Partial<BenchmarkRow>): BenchmarkRow => ({
  id: "q1",
  class: "short",
  split: "dev",
  absent: false,
  path: "home",
  round: 1,
  ms: 100,
  cards: [],
  ...over,
});

const run = (rows: BenchmarkRow[]): BenchmarkRun => ({
  meta: {
    format: BENCHMARK_FORMAT,
    createdAt: "2026-11-29T00:00:00Z",
    codeRef: "test",
    flags: {},
    dataset: { name: "t", queries: 1, sha256: "x" },
    rounds: 1,
    pageSize: { home: 50, chat: 30 },
    catalog: { publishedProducts: null },
  },
  rows,
});

describe("rowMetrics", () => {
  it("P@K, MRR, sizinti, tur dogrulugu ve havuzlanmis recall", () => {
    const r = row({ cards: [card(1, 0, true), card(2, 2), card(3, 1), card(4, 2)] });
    const m = rowMetrics(r, new Set([2, 4, 9]));
    expect(m.p5).toBeCloseTo(2 / 5);
    expect(m.mrr).toBeCloseTo(1 / 2);
    expect(m.leak10).toBeCloseTo(1 / 4);
    expect(m.typeAcc10).toBeCloseTo(3 / 4);
    expect(m.recall10).toBeCloseTo(2 / 3);
    expect(m.ndcg10).toBeGreaterThan(0);
    expect(m.ndcg10).toBeLessThan(1);
  });

  it("bos sonuc: sifir sonuc; absent sorguda dogru", () => {
    expect(rowMetrics(row({}), undefined)).toMatchObject({
      zero: true,
      typeAcc10: null,
      recall10: null,
    });
    expect(rowMetrics(row({ absent: true }), undefined)).toMatchObject({
      zero: false,
      absentOk: true,
    });
    expect(rowMetrics(row({ error: "timeout" }), undefined)).toMatchObject({
      zero: false,
      timeout: true,
    });
  });
});

describe("ozet ve karsilastirma", () => {
  it("yuzdelik en yakin sira", () => {
    expect(percentileOf([10, 20, 30, 40], 50)).toBe(20);
    expect(percentileOf([10, 20, 30, 40], 95)).toBe(40);
    expect(percentileOf([], 50)).toBeNull();
  });

  it("alaka ilk turdan, gecikme turlara gore", () => {
    const summary = summarizeRun(
      run([row({ cards: [card(1, 2)], ms: 900 }), row({ round: 2, cards: [card(1, 0)], ms: 100 })]),
    );
    expect(summary.home?.all.p5).toBeCloseTo(1 / 5);
    expect(summary.home?.latencyByRound[1]?.p50).toBe(900);
    expect(summary.home?.latencyByRound[2]?.p50).toBe(100);
  });

  it("ortak havuzla kiyas: kotu kosu regresyon verir", () => {
    const good = run([row({ cards: [card(1, 2), card(2, 2)] })]);
    const bad = run([row({ cards: [card(3, 0, true)] })]);
    expect(relevantPool([good, bad]).get("q1")?.size).toBe(2);
    const changes = compareBenchmarks(good, bad);
    expect(changes.find((c) => c.metric === "p5")?.regressed).toBe(true);
    expect(changes.find((c) => c.metric === "leak10")?.regressed).toBe(true);
  });
});

describe("filtre dogrulugu ve asama ozeti (F0a)", () => {
  const priced: BenchmarkQuery = {
    id: "price-x",
    class: "price",
    q: "x",
    type: "x",
    priceMinTl: 1000,
    priceMaxTl: 3000,
  };

  it("acik fiyat kisiti kurus tutarla denetlenir; fiyatsiz kart basarisiz", () => {
    expect(filterSatisfied(priced, 150_000)).toBe(true);
    expect(filterSatisfied(priced, 300_000)).toBe(true);
    expect(filterSatisfied(priced, 300_001)).toBe(false);
    expect(filterSatisfied(priced, 99_999)).toBe(false);
    expect(filterSatisfied(priced, null)).toBe(false);
    expect(filterSatisfied({ ...priced, priceMinTl: undefined, priceMaxTl: undefined }, 1)).toBe(
      null,
    );
  });

  it("acik kisitli sorgular yalniz rakamli fiyat ifadesi tasir", () => {
    const constrained = BENCHMARK_QUERIES.filter(hasExplicitFilter);
    expect(constrained.length).toBeGreaterThanOrEqual(7);
    for (const query of constrained) expect(query.q).toMatch(/\d/);
  });

  const row = (
    id: string,
    filterOk: boolean[] | undefined,
    stages?: BenchmarkRow["stages"],
  ): BenchmarkRow => ({
    id,
    class: "price",
    split: "dev",
    absent: false,
    path: "home",
    round: 1,
    ms: 100,
    cards: (filterOk ?? [true]).map((ok, i) => ({
      productId: i + 1,
      grade: 2,
      typeOk: true,
      leak: false,
      ...(filterOk ? { filterOk: ok } : {}),
    })),
    ...(stages ? { stages } : {}),
  });

  it("filterAcc10 yalniz kisitli satirlardan; kisit yoksa null", () => {
    expect(rowMetrics(row("a", [true, false, true, true]), undefined).filterAcc10).toBe(0.75);
    expect(rowMetrics(row("b", undefined), undefined).filterAcc10).toBeNull();
    const run: BenchmarkRun = {
      meta: {
        format: BENCHMARK_FORMAT,
        createdAt: "t",
        codeRef: "x",
        flags: {},
        dataset: { name: "d", queries: 2, sha256: "s" },
        rounds: 1,
        pageSize: { home: 50, chat: 30 },
        catalog: { publishedProducts: null },
      },
      rows: [row("a", [true, false]), row("b", undefined)],
    };
    expect(summarizeRun(run).home?.all.filterAcc10).toBe(0.5);
  });

  it("asama ozeti: sinir dolu/dolmamis ifade suresi, fallback ve cagri sayisi", () => {
    const stage = (statementMs: number, capped: boolean, tried: string[], calls: number) => ({
      acquireMs: 1,
      lookupsMs: 2,
      statementMs,
      startingFromMs: 3,
      searchCalls: calls,
      capped,
      stagesTried: tried,
    });
    const summary = summarizeStages([
      row("a", undefined, stage(900, true, ["exact"], 1)),
      row("b", undefined, stage(100, false, ["exact", "fuzzy"], 2)),
      row("c", undefined),
    ]);
    expect(summary?.rows).toBe(2);
    expect(summary?.cappedRate).toBe(0.5);
    expect(summary?.fallbackRate).toBe(0.5);
    expect(summary?.meanSearchCalls).toBe(1.5);
    expect(summary?.statementMsCapped.p50).toBe(900);
    expect(summary?.statementMsUncapped.p50).toBe(100);
    expect(summary?.candidatesMs.p50).toBeNull();
    expect(summarizeStages([row("c", undefined)])).toBeNull();
  });
});
