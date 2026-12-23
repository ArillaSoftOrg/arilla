/**
 * Kural seti oncesi korumanin (0170/0197) regresyon setindeki tabani (karar 0225). Bu test davranis
 * DEGISTIRMEZ; bugunku hatalari kimlikleriyle sabitler. Kural seti (SEARCH_RULES_MODE=on) ayni sette
 * `rules.test.ts` ile olculur; bir duzeltme buradaki listeyi de kisaltirsa liste guncellenir.
 */
import { describe, expect, it } from "vitest";
import { baselineSemanticOutcome, baselineTextOutcome, predict } from "./baseline.ts";
import { PAIR_CASES } from "./cases.ts";
import { pairReport } from "./metrics.ts";

describe("negatif eslesme tabani (kural seti oncesi)", () => {
  it("metin yolu: bilinen hatalar", () => {
    const report = pairReport(PAIR_CASES, predict(PAIR_CASES, baselineTextOutcome));
    console.info(
      "[rules-eval] baseline text",
      JSON.stringify({ ...report, failures: report.failures.length }),
    );
    expect(report.failures).toEqual(BASELINE_TEXT_FAILURES);
  });

  it("anlamsal yol: bilinen hatalar", () => {
    const report = pairReport(PAIR_CASES, predict(PAIR_CASES, baselineSemanticOutcome));
    console.info(
      "[rules-eval] baseline semantic",
      JSON.stringify({ ...report, failures: report.failures.length }),
    );
    expect(report.failures).toEqual(BASELINE_SEMANTIC_FAILURES);
  });
});

/** Metin yolu: tur iliskisi yok (supurge/parfum/koltuk/powerbank), DE yok, olumsuzluk/ozellik sozu korumayi kapatir. */
const BASELINE_TEXT_FAILURES: string[] = [
  "cam-02",
  "head-02",
  "lap-03",
  "lap-05",
  "pb-02",
  "pb-03",
  "pb-04",
  "perf-02",
  "perf-03",
  "perf-06",
  "perf-07",
  "perf-09",
  "phone-10",
  "phone-11",
  "phone-13",
  "phone-14",
  "phone-20",
  "phone-21",
  "phone-23",
  "phone-25",
  "sofa-02",
  "sofa-03",
  "sofa-05",
  "vac-02",
  "vac-03",
  "vac-04",
  "vac-07",
  "vac-12",
  "vac-17",
  "vac-18",
  "vac-19",
  "watch-02",
  "watch-03",
];
/** Anlamsal yol: ek olarak Turkce aksesuar basliklari ("iPhone 15 Kilif") taninmaz. */
const BASELINE_SEMANTIC_FAILURES: string[] = [
  "cam-02",
  "head-02",
  "lap-02",
  "lap-03",
  "pb-02",
  "pb-03",
  "pb-04",
  "perf-02",
  "perf-03",
  "perf-06",
  "perf-07",
  "perf-09",
  "phone-02",
  "phone-03",
  "phone-05",
  "phone-10",
  "phone-11",
  "phone-13",
  "phone-14",
  "phone-20",
  "phone-21",
  "phone-23",
  "phone-25",
  "sofa-02",
  "sofa-03",
  "sofa-05",
  "vac-02",
  "vac-03",
  "vac-04",
  "vac-07",
  "vac-12",
  "vac-17",
  "vac-18",
  "vac-19",
  "watch-02",
];
