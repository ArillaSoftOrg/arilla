/**
 * Kural seti (karar 0225) regresyon setinde: yerlesik set tum ciftlerde beklenen sonucu vermeli; taban
 * (0170/0197) ile karsilastirma raporu yazilir.
 */
import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT } from "../builtin.ts";
import { titleOutcome } from "../classify.ts";
import { planQuery } from "../plan.ts";
import type { ExpectedOutcome } from "./cases.ts";
import { PAIR_CASES } from "./cases.ts";
import { pairReport, pairReportByTag } from "./metrics.ts";

function rulesOutcome(query: string, title: string): ExpectedOutcome {
  const plan = planQuery(query, BUILTIN_RULE_SNAPSHOT);
  const outcome = titleOutcome(title, plan, BUILTIN_RULE_SNAPSHOT);
  return outcome === "conditional" ? "demote" : outcome;
}

describe("kural seti regresyon seti", () => {
  it("yerlesik set tum ciftlerde beklenen sonucu verir", () => {
    const predictions = PAIR_CASES.map((c) => ({
      id: c.id,
      predicted: rulesOutcome(c.query, c.title),
    }));
    const report = pairReport(PAIR_CASES, predictions);
    console.info("[rules-eval] rules", JSON.stringify(report));
    console.info(
      "[rules-eval] rules by tag",
      JSON.stringify(pairReportByTag(PAIR_CASES, predictions)),
    );
    const detail = report.failures.map((id) => {
      const c = PAIR_CASES.find((p) => p.id === id);
      return `${id}: ${c?.query} | ${c?.title} -> ${predictions.find((p) => p.id === id)?.predicted} (beklenen ${c?.expected})`;
    });
    expect(detail).toEqual([]);
    expect(report.falseExclusion).toBe(0);
  });

  it("sorgu plani: kip, bas tur, olumsuz/ozellik/istek", () => {
    const plan = (q: string) => planQuery(q, BUILTIN_RULE_SNAPSHOT);
    expect(plan("filtresi yıkanabilir süpürge")).toMatchObject({
      mode: "main",
      headType: "vacuum",
      feature: ["filter"],
    });
    expect(plan("kılıf olmayan telefon")).toMatchObject({ mode: "main", negated: ["case"] });
    expect(plan("handy ohne hülle")).toMatchObject({
      mode: "main",
      headType: "phone",
      negated: ["case"],
    });
    expect(plan("dyson v15 yedek filtre")).toMatchObject({
      mode: "accessory",
      requested: ["filter"],
    });
    expect(plan("staubsaugerbeutel bosch")).toMatchObject({
      mode: "accessory",
      requested: ["dust_bag"],
    });
    expect(plan("süpürge toz torbası")).toMatchObject({ mode: "accessory", headType: "vacuum" });
    expect(plan("fırçasız matkap").mode).toBe("main");
    expect(plan("kılıflı telefon")).toMatchObject({ mode: "main", feature: ["case"] });
    // 0170 istek sozleri korunur: arac/oto, "aksesuar".
    expect(plan("araba koltuk minderi").mode).toBe("accessory");
    expect(plan("").demote).toEqual([]);
  });

  it("aksesuar kipinde olumsuzlanan sinif yine elenir", () => {
    const plan = planQuery("iphone 15 aksesuar kılıf hariç", BUILTIN_RULE_SNAPSHOT);
    expect(plan.mode).toBe("accessory");
    expect(titleOutcome("iPhone 15 Silikon Kılıf", plan, BUILTIN_RULE_SNAPSHOT)).toBe("exclude");
    expect(titleOutcome("iPhone 15 Şarj Kablosu", plan, BUILTIN_RULE_SNAPSHOT)).toBe("main");
  });

  it("kosullu ve kesin kural davranisi", () => {
    const snapshot = {
      ...BUILTIN_RULE_SNAPSHOT,
      version: 7,
      rules: BUILTIN_RULE_SNAPSHOT.rules.map((r) =>
        r.id === "builtin:vacuum:dust_bag"
          ? { ...r, behavior: "conditional_exclude" as const, minMainInPool: 5 }
          : r.id === "builtin:vacuum:hose"
            ? { ...r, behavior: "hard_exclude" as const }
            : r,
      ),
    };
    const plan = planQuery("süpürge", snapshot);
    expect(plan.minMainInPool).toBe(5);
    expect(titleOutcome("Toz Torbası Philips Uyumlu", plan, snapshot)).toBe("conditional");
    expect(titleOutcome("Süpürge Hortumu", plan, snapshot)).toBe("exclude");
    expect(titleOutcome("Philips Dikey Süpürge", plan, snapshot)).toBe("main");
  });
});

describe("kontrol seti (ayarlanmadi)", () => {
  it("genelleme: yanlis eleme ve yanlis asagi itme yok, sizinti tabandan dusuk", async () => {
    const { HOLDOUT_CASES } = await import("./holdout.ts");
    const { baselineTextOutcome } = await import("./baseline.ts");
    const rules = pairReport(
      HOLDOUT_CASES,
      HOLDOUT_CASES.map((c) => ({ id: c.id, predicted: rulesOutcome(c.query, c.title) })),
    );
    const base = pairReport(
      HOLDOUT_CASES,
      HOLDOUT_CASES.map((c) => ({ id: c.id, predicted: baselineTextOutcome(c.query, c.title) })),
    );
    console.info("[rules-eval] holdout rules", JSON.stringify(rules));
    console.info("[rules-eval] holdout baseline", JSON.stringify(base));
    expect(rules.falseExclusion).toBe(0);
    expect(rules.falseDemotion).toBe(0);
    expect(rules.leakage).toBeLessThan(base.leakage);
    // 29 Kas 2026 ilk olcum (ayarlama yapilmadan): kamera lens koruyucu, DE bilesik zerstauber,
    // sarj kutusu kapsam disi (sogutucu stand 4 Ara 2026 kapsandi). Liste kisalirsa guncellenir; uzarsa regresyondur.
    // h-03 (kamera lens koruyucu) 5 Ara 2026 kapsandi.
    expect(rules.failures).toEqual(["h-15", "h-21"]);
  });
});
