/**
 * Negatif eslesme metrikleri (karar 0225). Saf fonksiyonlar.
 *
 * Cift duzeyi (sorgu, baslik -> beklenen/tahmin):
 * - sizinti (leakage): elenmesi/asagi itilmesi gereken aksesuarin ana kademede kalma orani;
 * - yanlis asagi itme (false demotion): ana kalmasi gereken basligin asagi itilmesi ya da elenmesi;
 * - yanlis eleme (false exclusion): elenmemesi gereken basligin elenmesi (en pahali hata);
 * - istenen aksesuar kaybi: aksesuar niyetli sorguda istenen basligin ana kademeden dusmesi.
 *
 * Sirali liste duzeyi (entegrasyon/katalog olcumu): P@k, R@k, sizinti@k.
 */
import type { CaseTag, ExpectedOutcome, PairCase } from "./cases.ts";

export interface PairPrediction {
  id: string;
  predicted: ExpectedOutcome;
}

export interface PairReport {
  total: number;
  correct: number;
  accuracy: number;
  /** Beklenen demote/exclude olup ana kademede kalan / beklenen demote+exclude. */
  leakage: number;
  /** Beklenen main olup demote ya da exclude edilen / beklenen main. */
  falseDemotion: number;
  /** Beklenen main/demote olup exclude edilen / beklenen main+demote. */
  falseExclusion: number;
  /** Aksesuar niyetli sorguda beklenen main olup main kalmayan / o kume. */
  requestedLoss: number;
  /** Hatali cift kimlikleri (sirali). */
  failures: string[];
}

function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : numerator / denominator;
}

export function pairReport(
  cases: readonly PairCase[],
  predictions: readonly PairPrediction[],
): PairReport {
  const byId = new Map(predictions.map((p) => [p.id, p.predicted]));
  let correct = 0;
  let leakN = 0;
  let leakD = 0;
  let demoteN = 0;
  let demoteD = 0;
  let excludeN = 0;
  let excludeD = 0;
  let lossN = 0;
  let lossD = 0;
  const failures: string[] = [];
  for (const c of cases) {
    const predicted = byId.get(c.id);
    if (predicted === undefined) throw new Error(`tahmin yok: ${c.id}`);
    if (predicted === c.expected) correct += 1;
    else failures.push(c.id);
    if (c.expected !== "main") {
      leakD += 1;
      if (predicted === "main") leakN += 1;
    } else {
      demoteD += 1;
      if (predicted !== "main") demoteN += 1;
    }
    if (c.expected !== "exclude") {
      excludeD += 1;
      if (predicted === "exclude") excludeN += 1;
    }
    if (c.intent === "accessory" && c.expected === "main") {
      lossD += 1;
      if (predicted !== "main") lossN += 1;
    }
  }
  return {
    total: cases.length,
    correct,
    accuracy: ratio(correct, cases.length),
    leakage: ratio(leakN, leakD),
    falseDemotion: ratio(demoteN, demoteD),
    falseExclusion: ratio(excludeN, excludeD),
    requestedLoss: ratio(lossN, lossD),
    failures: failures.sort(),
  };
}

/** Etiket kirilimi: her etiket icin ayni rapor. */
export function pairReportByTag(
  cases: readonly PairCase[],
  predictions: readonly PairPrediction[],
): Partial<Record<CaseTag, PairReport>> {
  const out: Partial<Record<CaseTag, PairReport>> = {};
  const tags = new Set(cases.flatMap((c) => c.tags));
  for (const tag of tags) {
    const subset = cases.filter((c) => c.tags.includes(tag));
    out[tag] = pairReport(subset, predictions);
  }
  return out;
}

/** P@k: ilk k icindeki ilgili sonuc / k (liste k'dan kisaysa yine k'ya bolunur). */
export function precisionAtK(
  ranked: readonly number[],
  relevant: ReadonlySet<number>,
  k: number,
): number {
  if (k <= 0) return 0;
  return ranked.slice(0, k).filter((id) => relevant.has(id)).length / k;
}

/** R@k: ilk k icindeki ilgili sonuc / toplam ilgili. */
export function recallAtK(
  ranked: readonly number[],
  relevant: ReadonlySet<number>,
  k: number,
): number {
  if (relevant.size === 0) return 0;
  return ranked.slice(0, k).filter((id) => relevant.has(id)).length / relevant.size;
}

/** Sizinti@k: ana urun niyetli sorguda ilk k icindeki aksesuar/parca orani (bos liste 0). */
export function leakageAtK(
  ranked: readonly number[],
  accessories: ReadonlySet<number>,
  k: number,
): number {
  const top = ranked.slice(0, k);
  return top.length === 0 ? 0 : top.filter((id) => accessories.has(id)).length / top.length;
}

/** Yuzdelik (p95 vb.), en yakin sira yontemi. Bos dizi icin NaN. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[rank] as number;
}
