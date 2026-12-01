/**
 * Arama benchmark'i metrikleri ve ozeti (plan F-1). Saf fonksiyonlar.
 *
 * Recall havuzlanir (TREC pooling): bir sorgunun "bilinen ilgili" kumesi, verilen TUM
 * kosularin (yollar, turlar, ablasyon kosulari) ilk N kartinda kademe 2 alan urunlerin
 * birlesimidir. Katalogun tamamini tarayan yargi sorgusu uretimde calistirilmaz; bu
 * yuzden recall mutlak degil, karsilastirilan kosulara goredir (rapor bunu soyler).
 */
import {
  compareRuns,
  type Direction,
  type MetricChange,
  mean,
  ndcgAtK,
  precisionAtK,
} from "../../../eval/metrics.ts";
import type { BenchmarkClass, Split } from "./judge.ts";

export const BENCHMARK_FORMAT = "arilla.search-benchmark/v1";

export type BenchmarkPath = "home" | "chat";

export interface JudgedCard {
  productId: number;
  grade: 0 | 1 | 2;
  typeOk: boolean;
  leak: boolean;
  /** Acik fiyat kisitini sagliyor mu; sorguda kisit yoksa yok (F0a). */
  filterOk?: boolean;
}

/**
 * Bir sorgu calismasinin asama kirilimi (F0a, `BENCH_STAGES=1`). Sureler ms; plan alanlari yalniz
 * `BENCH_EXPLAIN=1` ile dolar (EXPLAIN ayni islemde ikinci kez kosar, `ms`'yi sisirir).
 */
export interface StageBreakdown {
  acquireMs: number;
  lookupsMs: number;
  statementMs: number;
  startingFromMs: number;
  /** Ayni istekte `search()` cagri sayisi (exact + fallback adimlari; tekrar). */
  searchCalls: number;
  capped: boolean;
  stagesTried: string[];
  /** `offersMs` null: `best_offer` CTE satir ici alindi (tek tuketici); suresi `restMs` icindedir. */
  plan?: { candidatesMs: number; candidates: number; offersMs: number | null; restMs: number };
}

export interface BenchmarkRow {
  id: string;
  class: BenchmarkClass;
  split: Split;
  absent: boolean;
  path: BenchmarkPath;
  round: number;
  ms: number;
  /** `timeout` (57014) ya da hata kodu. */
  error?: string;
  /** `results` | `fallback` | `empty` (searchWithFallback modu). */
  mode?: string;
  stage?: string;
  /** Sirali kartlar (en cok sayfa boyu). */
  cards: JudgedCard[];
  stages?: StageBreakdown;
}

export interface BenchmarkMeta {
  format: typeof BENCHMARK_FORMAT;
  createdAt: string;
  codeRef: string;
  /** Arama bayraklari (yalniz SEARCH_/SEMANTIC_/QUERY_ onekli, gizli olmayan degerler). */
  flags: Record<string, string>;
  dataset: { name: string; queries: number; sha256: string };
  rounds: number;
  pageSize: Record<BenchmarkPath, number>;
  catalog: { publishedProducts: number | null };
}

export interface BenchmarkRun {
  meta: BenchmarkMeta;
  rows: BenchmarkRow[];
}

/** Sorgu basina bilinen ilgili urunler (kademe 2), verilen kosularin birlesimi. */
export function relevantPool(runs: readonly BenchmarkRun[]): Map<string, Set<number>> {
  const pool = new Map<string, Set<number>>();
  for (const run of runs) {
    for (const row of run.rows) {
      const set = pool.get(row.id) ?? new Set<number>();
      for (const card of row.cards) if (card.grade === 2) set.add(card.productId);
      pool.set(row.id, set);
    }
  }
  return pool;
}

export interface RowMetrics {
  p5: number;
  p10: number;
  ndcg10: number;
  mrr: number;
  /** Havuzlanmis recall; havuz bossa null. */
  recall10: number | null;
  recall50: number | null;
  /** Ilk 10 kartta dogru urun turu orani; sonuc yoksa null. */
  typeAcc10: number | null;
  /** Ilk 10 kartta sizinti (aksesuar / parca) orani; sonuc yoksa null. */
  leak10: number | null;
  /** Ilk 10 kartta acik fiyat kisitini saglayan oran; kisit ya da sonuc yoksa null. */
  filterAcc10: number | null;
  zero: boolean;
  timeout: boolean;
  /** `absent` sorguda bos sonuc dogru mu. */
  absentOk: boolean | null;
}

function share(cards: readonly JudgedCard[], pick: (card: JudgedCard) => boolean): number | null {
  return cards.length === 0 ? null : cards.filter(pick).length / cards.length;
}

export function rowMetrics(row: BenchmarkRow, pool: ReadonlySet<number> | undefined): RowMetrics {
  const relevance = row.cards.map((card) => (card.grade === 2 ? 1 : 0));
  const grades = row.cards.map((card) => card.grade as number);
  const first = row.cards.findIndex((card) => card.grade === 2);
  const top10 = row.cards.slice(0, 10);
  const recallAt = (k: number): number | null => {
    if (!pool || pool.size === 0) return null;
    const hits = row.cards.slice(0, k).filter((card) => pool.has(card.productId)).length;
    return hits / Math.min(pool.size, k);
  };
  // Ideal sira: havuzdaki ilgili urunler kademe 2 + bu kosunun kalan kademeleri.
  const ideal = [...(pool ? [...pool].map(() => 2) : []), ...grades.filter((g) => g < 2)];
  return {
    p5: precisionAtK(relevance, 5),
    p10: precisionAtK(relevance, 10),
    ndcg10: row.absent ? 0 : ndcgAtK(grades, 10, ideal.length > 0 ? ideal : grades),
    mrr: first === -1 ? 0 : 1 / (first + 1),
    recall10: recallAt(10),
    recall50: recallAt(50),
    typeAcc10: share(top10, (card) => card.typeOk),
    leak10: share(top10, (card) => card.leak),
    filterAcc10: top10.some((card) => card.filterOk !== undefined)
      ? share(top10, (card) => card.filterOk === true)
      : null,
    zero: !row.absent && !row.error && row.cards.length === 0,
    timeout: row.error === "timeout",
    absentOk: row.absent ? row.cards.length === 0 : null,
  };
}

/** Sirali degerlerde en yakin sira yuzdeligi (p 0-100). */
export function percentileOf(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index] ?? null;
}

const nonNull = (values: readonly (number | null)[]): number[] =>
  values.filter((v): v is number => v !== null);

export interface GroupSummary {
  queries: number;
  p5: number;
  p10: number;
  ndcg10: number;
  mrr: number;
  recall10: number;
  recall50: number;
  typeAcc10: number;
  leak10: number;
  /** Kisitli sorgularda ortalama; kisitli sorgu yoksa null (karsilastirmaya girmez). */
  filterAcc10: number | null;
  zeroRate: number;
  timeoutRate: number;
  absentOk: number | null;
  latencyMs: { p50: number | null; p95: number | null; p99: number | null };
}

function summarizeGroup(
  rows: readonly BenchmarkRow[],
  pool: ReadonlyMap<string, Set<number>>,
): GroupSummary {
  // Alaka ilk turdan (siralama turdan bagimsiz); gecikme tum turlardan.
  const relevanceRows = rows.filter((row) => row.round === 1);
  const metrics = relevanceRows.map((row) => rowMetrics(row, pool.get(row.id)));
  const scored = metrics.filter((_, i) => !relevanceRows[i]?.absent);
  const absent = metrics.map((m) => m.absentOk).filter((v): v is boolean => v !== null);
  const ms = rows.map((row) => row.ms);
  return {
    queries: relevanceRows.length,
    p5: mean(scored.map((m) => m.p5)),
    p10: mean(scored.map((m) => m.p10)),
    ndcg10: mean(scored.map((m) => m.ndcg10)),
    mrr: mean(scored.map((m) => m.mrr)),
    recall10: mean(nonNull(scored.map((m) => m.recall10))),
    recall50: mean(nonNull(scored.map((m) => m.recall50))),
    typeAcc10: mean(nonNull(scored.map((m) => m.typeAcc10))),
    leak10: mean(nonNull(scored.map((m) => m.leak10))),
    filterAcc10: (() => {
      const values = nonNull(scored.map((m) => m.filterAcc10));
      return values.length === 0 ? null : mean(values);
    })(),
    zeroRate: mean(scored.map((m) => (m.zero ? 1 : 0))),
    timeoutRate: mean(metrics.map((m) => (m.timeout ? 1 : 0))),
    absentOk: absent.length === 0 ? null : mean(absent.map((v) => (v ? 1 : 0))),
    latencyMs: { p50: percentileOf(ms, 50), p95: percentileOf(ms, 95), p99: percentileOf(ms, 99) },
  };
}

export interface PathSummary {
  all: GroupSummary;
  dev: GroupSummary;
  holdout: GroupSummary;
  byClass: Partial<Record<BenchmarkClass, GroupSummary>>;
  /** Tur bazinda gecikme: tur 1 soguk, sonrakiler sicak onbellek. */
  latencyByRound: Record<number, { p50: number | null; p95: number | null; p99: number | null }>;
}

export function summarizeRun(
  run: BenchmarkRun,
  pool: ReadonlyMap<string, Set<number>> = relevantPool([run]),
): Partial<Record<BenchmarkPath, PathSummary>> {
  const out: Partial<Record<BenchmarkPath, PathSummary>> = {};
  for (const path of ["home", "chat"] as const) {
    const rows = run.rows.filter((row) => row.path === path);
    if (rows.length === 0) continue;
    const byClass: Partial<Record<BenchmarkClass, GroupSummary>> = {};
    for (const cls of new Set(rows.map((row) => row.class))) {
      byClass[cls] = summarizeGroup(
        rows.filter((row) => row.class === cls),
        pool,
      );
    }
    const latencyByRound: PathSummary["latencyByRound"] = {};
    for (const round of new Set(rows.map((row) => row.round))) {
      const ms = rows.filter((row) => row.round === round).map((row) => row.ms);
      latencyByRound[round] = {
        p50: percentileOf(ms, 50),
        p95: percentileOf(ms, 95),
        p99: percentileOf(ms, 99),
      };
    }
    out[path] = {
      all: summarizeGroup(rows, pool),
      dev: summarizeGroup(
        rows.filter((row) => row.split === "dev"),
        pool,
      ),
      holdout: summarizeGroup(
        rows.filter((row) => row.split === "holdout"),
        pool,
      ),
      byClass,
      latencyByRound,
    };
  }
  return out;
}

export const BENCHMARK_DIRECTIONS: Readonly<Record<string, Direction>> = {
  p5: "higher",
  p10: "higher",
  ndcg10: "higher",
  mrr: "higher",
  recall10: "higher",
  recall50: "higher",
  typeAcc10: "higher",
  leak10: "lower",
  filterAcc10: "higher",
  zeroRate: "lower",
  timeoutRate: "lower",
};

function flatten(group: GroupSummary): Record<string, number> {
  const { latencyMs: _latency, absentOk: _absent, queries: _queries, filterAcc10, ...rest } = group;
  return filterAcc10 === null ? rest : { ...rest, filterAcc10 };
}

type Percentiles = { p50: number | null; p95: number | null; p99: number | null };

export interface StageSummary {
  rows: number;
  acquireMs: Percentiles;
  lookupsMs: Percentiles;
  statementMs: Percentiles;
  startingFromMs: Percentiles;
  /** Plan payi (yalniz EXPLAIN'li satirlar). */
  candidatesMs: Percentiles;
  offersMs: Percentiles;
  restMs: Percentiles;
  candidates: Percentiles;
  /** Aday siniri dolan satir orani. */
  cappedRate: number;
  /** Fallback adimina inen satir orani (exact disinda adim denendi). */
  fallbackRate: number;
  /** Ortalama `search()` cagrisi (1 = tek ifade). */
  meanSearchCalls: number;
  /** Yalniz aday siniri dolan / dolmayan satirlarin ifade suresi. */
  statementMsCapped: Percentiles;
  statementMsUncapped: Percentiles;
}

function percentiles(values: readonly number[]): Percentiles {
  return {
    p50: percentileOf(values, 50),
    p95: percentileOf(values, 95),
    p99: percentileOf(values, 99),
  };
}

/** Asama kirilimi ozeti (F0a). Asama alani olmayan satirlar atlanir; hic yoksa null. */
export function summarizeStages(rows: readonly BenchmarkRow[]): StageSummary | null {
  const staged = rows.filter(
    (row): row is BenchmarkRow & { stages: StageBreakdown } => row.stages !== undefined,
  );
  if (staged.length === 0) return null;
  const pick = (f: (s: StageBreakdown) => number | undefined) =>
    staged.map((row) => f(row.stages)).filter((v): v is number => v !== undefined);
  return {
    rows: staged.length,
    acquireMs: percentiles(pick((s) => s.acquireMs)),
    lookupsMs: percentiles(pick((s) => s.lookupsMs)),
    statementMs: percentiles(pick((s) => s.statementMs)),
    startingFromMs: percentiles(pick((s) => s.startingFromMs)),
    candidatesMs: percentiles(pick((s) => s.plan?.candidatesMs)),
    offersMs: percentiles(pick((s) => s.plan?.offersMs ?? undefined)),
    restMs: percentiles(pick((s) => s.plan?.restMs)),
    candidates: percentiles(pick((s) => s.plan?.candidates)),
    cappedRate: mean(staged.map((row) => (row.stages.capped ? 1 : 0))),
    fallbackRate: mean(
      staged.map((row) => (row.stages.stagesTried.some((stage) => stage !== "exact") ? 1 : 0)),
    ),
    meanSearchCalls: mean(staged.map((row) => row.stages.searchCalls)),
    statementMsCapped: percentiles(
      staged.filter((row) => row.stages.capped).map((row) => row.stages.statementMs),
    ),
    statementMsUncapped: percentiles(
      staged.filter((row) => !row.stages.capped).map((row) => row.stages.statementMs),
    ),
  };
}

/**
 * Iki kosuyu ORTAK havuzla karsilastirir (havuz iki kosunun birlesimi: recall adil olur).
 * Varsayilan bolum `dev`: ayar yaparken holdout okunmaz.
 */
export function compareBenchmarks(
  baseline: BenchmarkRun,
  current: BenchmarkRun,
  options: { path?: BenchmarkPath; split?: "all" | Split; tolerance?: number } = {},
): MetricChange[] {
  const pool = relevantPool([baseline, current]);
  const path = options.path ?? "home";
  const split = options.split ?? "dev";
  const before = summarizeRun(baseline, pool)[path]?.[split];
  const after = summarizeRun(current, pool)[path]?.[split];
  if (!before || !after) return [];
  return compareRuns(
    flatten(before),
    flatten(after),
    BENCHMARK_DIRECTIONS,
    options.tolerance ?? 0.01,
  );
}
