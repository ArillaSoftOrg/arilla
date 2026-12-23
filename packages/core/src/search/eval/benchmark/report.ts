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
import { foldForMatch } from "../../text-match.ts";
import {
  type BenchmarkCategory,
  type BenchmarkClass,
  type RelevanceTier,
  type Split,
  TIER_GAIN,
} from "./judge.ts";
import type { BenchmarkManifest } from "./manifest.ts";

export const BENCHMARK_FORMAT = "arilla.search-benchmark/v1";

export type BenchmarkPath = "home" | "chat";

export interface JudgedCard {
  productId: number;
  grade: 0 | 1 | 2;
  typeOk: boolean;
  leak: boolean;
  /** Acik fiyat kisitini sagliyor mu; sorguda kisit yoksa yok (F0a). */
  filterOk?: boolean;
  /** Derecelendirilmis uygunluk; eski kayitlarda yok. */
  tier?: RelevanceTier;
  excluded?: boolean;
  /** Urun basligi: insan onayi paketi, mukerrer olcumu ve dondurulmus set icin (kisisel veri degil). */
  title?: string;
  merchant?: string | null;
  /** Kartta gosterilen en dusuk fiyat (kurus): dondurulmus set bunu tohumlar. */
  priceKurus?: number | null;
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
  category?: BenchmarkCategory;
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
  /** Sozluk, kural surumu, indeks ve arama ayarlari (karar 0304); eski kayitlarda yok. */
  manifest?: BenchmarkManifest;
  /** Canli yuk siniri nedeniyle beklenen sure (ms). */
  throttledMs?: number;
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
  /** Ilk 30 kartta kademe 2 orani (bos yerler basarisiz sayilmaz: donen kartlar uzerinden). */
  p30: number | null;
  /** Ilk 10 kartta birincil niyet (primary / alternative) orani. */
  primary10: number | null;
  /** Ilk 10 kartta ikincil niyet (dogru tur, beklenmeyen alt tur) orani. */
  secondary10: number | null;
  /** Derecelendirilmis nDCG@10 (kazanc: TIER_GAIN). */
  gndcg10: number | null;
  /** Ilk 10 kartta acik sart ihlali (dislanan marka / fiyat) orani. */
  violation10: number | null;
  /** Ilk 30 kartta ayni basligin tekrari orani. */
  dup30: number | null;
}

function share(cards: readonly JudgedCard[], pick: (card: JudgedCard) => boolean): number | null {
  return cards.length === 0 ? null : cards.filter(pick).length / cards.length;
}

/** Kaba urun dili tahmini (baslik): raporlama kirilimi icindir, etiket degildir. */
export function titleLanguage(title: string): "tr" | "en" {
  return /[çğışöüÇĞİŞÖÜ]|\b(icin|uyumlu|erkek|kadin|siyah|beyaz|seti|takimi)\b/i.test(title)
    ? "tr"
    : "en";
}

function duplicateShare(cards: readonly JudgedCard[]): number | null {
  const titles = cards.flatMap((card) => (card.title ? [foldForMatch(card.title).trim()] : []));
  return titles.length === 0 ? null : (titles.length - new Set(titles).size) / titles.length;
}

function gradedNdcg(cards: readonly JudgedCard[]): number | null {
  if (cards.length === 0 || cards.some((card) => card.tier === undefined)) return null;
  const gains = cards.map((card) => TIER_GAIN[card.tier as RelevanceTier]);
  const dcg = (values: readonly number[]) =>
    values.slice(0, 10).reduce((sum, gain, i) => sum + gain / Math.log2(i + 2), 0);
  // Ideal: 10 yerin tamami birincil. Az sonuc ya da ilgisiz dolgu ayni sekilde eksik sayilir.
  return dcg(gains) / dcg(Array(10).fill(TIER_GAIN.primary));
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
    p30: share(row.cards.slice(0, 30), (card) => card.grade === 2),
    primary10: top10.every((card) => card.tier !== undefined)
      ? share(top10, (card) => card.tier === "primary" || card.tier === "alternative")
      : null,
    secondary10: top10.every((card) => card.tier !== undefined)
      ? share(top10, (card) => card.tier === "secondary")
      : null,
    gndcg10: gradedNdcg(row.cards),
    violation10: top10.some((card) => card.excluded || card.filterOk !== undefined)
      ? share(top10, (card) => card.excluded === true || card.filterOk === false)
      : null,
    dup30: duplicateShare(row.cards.slice(0, 30)),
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
  p30: number;
  primary10: number | null;
  secondary10: number | null;
  gndcg10: number | null;
  violation10: number | null;
  dup30: number | null;
}

const meanOrNull = (values: readonly (number | null)[]): number | null => {
  const known = nonNull(values);
  return known.length === 0 ? null : mean(known);
};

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
    p30: mean(nonNull(scored.map((m) => m.p30))),
    primary10: meanOrNull(scored.map((m) => m.primary10)),
    secondary10: meanOrNull(scored.map((m) => m.secondary10)),
    gndcg10: meanOrNull(scored.map((m) => m.gndcg10)),
    violation10: meanOrNull(scored.map((m) => m.violation10)),
    dup30: meanOrNull(scored.map((m) => m.dup30)),
  };
}

export interface PathSummary {
  all: GroupSummary;
  dev: GroupSummary;
  holdout: GroupSummary;
  byClass: Partial<Record<BenchmarkClass, GroupSummary>>;
  byCategory: Partial<Record<BenchmarkCategory, GroupSummary>>;
  regression: GroupSummary;
  validation: GroupSummary;
  /** Ilk 30 kartin magaza ve urun dili dagilimi; `primary` o dilimdeki birincil niyet orani. */
  byMerchant: Record<string, SliceShare>;
  byLanguage: Record<string, SliceShare>;
  /** Tur bazinda gecikme: tur 1 soguk, sonrakiler sicak onbellek. */
  latencyByRound: Record<number, { p50: number | null; p95: number | null; p99: number | null }>;
}

export interface SliceShare {
  cards: number;
  primary: number;
}

function slices(
  rows: readonly BenchmarkRow[],
  keyOf: (card: JudgedCard) => string | null,
): Record<string, SliceShare> {
  const acc = new Map<string, { cards: number; primary: number }>();
  for (const row of rows) {
    if (row.round !== 1) continue;
    for (const card of row.cards.slice(0, 30)) {
      const key = keyOf(card);
      if (key === null) continue;
      const slot = acc.get(key) ?? { cards: 0, primary: 0 };
      slot.cards += 1;
      if (card.tier === "primary" || card.tier === "alternative") slot.primary += 1;
      acc.set(key, slot);
    }
  }
  return Object.fromEntries(
    [...acc].map(([key, s]) => [key, { cards: s.cards, primary: s.primary / s.cards }]),
  );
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
    const byCategory: PathSummary["byCategory"] = {};
    for (const category of new Set(rows.flatMap((row) => (row.category ? [row.category] : [])))) {
      byCategory[category] = summarizeGroup(
        rows.filter((row) => row.category === category),
        pool,
      );
    }
    out[path] = {
      byCategory,
      regression: summarizeGroup(
        rows.filter((row) => row.split === "regression"),
        pool,
      ),
      validation: summarizeGroup(
        rows.filter((row) => row.split === "validation"),
        pool,
      ),
      byMerchant: slices(rows, (card) => card.merchant ?? null),
      byLanguage: slices(rows, (card) => (card.title ? titleLanguage(card.title) : null)),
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
  p30: "higher",
  primary10: "higher",
  secondary10: "lower",
  gndcg10: "higher",
  violation10: "lower",
  dup30: "lower",
};

function flatten(group: GroupSummary): Record<string, number> {
  const { latencyMs: _latency, absentOk: _absent, queries: _queries, ...rest } = group;
  return Object.fromEntries(
    Object.entries(rest).filter((entry): entry is [string, number] => entry[1] !== null),
  );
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

/** Kapida izlenen metrikler. `recall10` yalniz sabit (etiketlerden gelen) havuzla anlamlidir. */
const GATE_METRICS = [
  "p10",
  "typeAcc10",
  "leak10",
  "primary10",
  "secondary10",
  "violation10",
  "zeroRate",
  "timeoutRate",
];

export interface GateFailure {
  scope: string;
  metric: string;
  baseline: number;
  current: number;
}

/** Kapsam (`tum`, kategori, `sinif:x`) -> metrik -> olculen kosudan kosuya oynama. */
export type NoiseFloor = Record<string, Record<string, number>>;

export interface GateOptions {
  /** Etiketli dondurulmus katalog: bilinen ilgili kume sabittir, `recall10` kapiya girer. */
  pool?: ReadonlyMap<string, Set<number>>;
  /** Belirlenimci (dondurulmus) girdi: bir sorguda TEK kartin kotulesmesi bile basarisizlik. */
  strict?: boolean;
  /** Canli karsilastirmada ayni girdiyle iki kosunun farki (`noiseFloor`): tolerans bunun altina inmez. */
  noise?: NoiseFloor;
  /** p95 gerilemesi (%25 + 500 ms) basarisizlik sayilsin mi (yalniz ayni makinedeki canli kosular). */
  latency?: boolean;
}

function scopesOf(summary: PathSummary): [string, GroupSummary][] {
  return [
    ["tum", summary.all],
    ...Object.entries(summary.byCategory).map(
      ([key, group]) => [key, group] as [string, GroupSummary],
    ),
    ...Object.entries(summary.byClass).map(
      ([key, group]) => [`sinif:${key}`, group] as [string, GroupSummary],
    ),
  ];
}

/** Ayni girdiyle iki kosunun kapsam ve metrik bazinda mutlak farki: olcum belirsizligi. */
export function noiseFloor(
  a: BenchmarkRun,
  b: BenchmarkRun,
  path: BenchmarkPath = "chat",
): NoiseFloor {
  const pool = relevantPool([a, b]);
  const first = summarizeRun(a, pool)[path];
  const second = summarizeRun(b, pool)[path];
  const out: NoiseFloor = {};
  if (!first || !second) return out;
  const other = new Map(scopesOf(second));
  for (const [scope, group] of scopesOf(first)) {
    const next = other.get(scope);
    if (!next) continue;
    const x = flatten(group);
    const y = flatten(next);
    out[scope] = Object.fromEntries(
      Object.entries(x).flatMap(([metric, value]) =>
        y[metric] === undefined ? [] : [[metric, Math.abs(value - y[metric])]],
      ),
    );
  }
  return out;
}

/**
 * Kalite kapisi: genel ortalama iyilesse bile TEK bir kategoride / sorgu turunde ciddi gerileme ya da
 * dogrulanmis bir eski hatanin (regression) geri gelmesi basarisizliktir.
 *
 * Tolerans orneklem buyuklugune gore: n sorguluk grupta bir sorgunun ilk 10'undaki BIR kartin
 * degismesi ortalamayi 1 / (10 n) oynatir. Belirlenimci girdide tek kart bile tolere edilmez
 * (yarim kart payi); canli girdide en az 3 kart ya da 0.03, ayrica olculen gurultu tabani.
 * Regresyon sorgulari tek tek, toleranssiz (yalniz kayan nokta payi) karsilastirilir.
 */
export function qualityGate(
  baseline: BenchmarkRun,
  current: BenchmarkRun,
  path: BenchmarkPath = "chat",
  options: GateOptions = {},
): GateFailure[] {
  const pool = options.pool ?? relevantPool([baseline, current]);
  const metrics = options.pool ? [...GATE_METRICS, "recall10"] : GATE_METRICS;
  const before = summarizeRun(baseline, pool)[path];
  const after = summarizeRun(current, pool)[path];
  if (!before || !after) return [{ scope: "run", metric: "eksik_yol", baseline: 1, current: 0 }];
  const failures: GateFailure[] = [];
  const nextScopes = new Map(scopesOf(after));
  for (const [scope, group] of scopesOf(before)) {
    const next = nextScopes.get(scope);
    if (!next) {
      failures.push({ scope, metric: "kategori_eksik", baseline: 1, current: 0 });
      continue;
    }
    const n = Math.max(1, group.queries);
    const base = options.strict ? 0.05 / n : scope === "tum" ? 0.01 : Math.max(0.03, 0.3 / n);
    const previous = flatten(group);
    const following = flatten(next);
    for (const metric of metrics) {
      const x = previous[metric];
      const y = following[metric];
      if (x === undefined || y === undefined) continue;
      const tolerance = Math.max(base, options.noise?.[scope]?.[metric] ?? 0) + 1e-9;
      const worse = BENCHMARK_DIRECTIONS[metric] === "higher" ? x - y : y - x;
      if (worse > tolerance) failures.push({ scope, metric, baseline: x, current: y });
    }
  }
  if (options.latency) {
    const x = before.all.latencyMs.p95;
    const y = after.all.latencyMs.p95;
    if (x !== null && y !== null && y > x * 1.25 + 500) {
      failures.push({ scope: "tum", metric: "p95", baseline: x, current: y });
    }
  }
  const rowsOf = (run: BenchmarkRun) =>
    run.rows.filter((r) => r.path === path && r.round === 1 && r.split === "regression");
  const nextRows = new Map(rowsOf(current).map((row) => [row.id, row]));
  for (const row of rowsOf(baseline)) {
    const next = nextRows.get(row.id);
    if (!next) {
      failures.push({ scope: row.id, metric: "sorgu_eksik", baseline: 1, current: 0 });
      continue;
    }
    if (next.error && !row.error) {
      failures.push({ scope: row.id, metric: next.error, baseline: 0, current: 1 });
      continue;
    }
    const a = rowMetrics(row, pool.get(row.id));
    const b = rowMetrics(next, pool.get(row.id));
    for (const metric of metrics) {
      const x = a[metric as keyof RowMetrics] as number | null | undefined;
      const y = b[metric as keyof RowMetrics] as number | null | undefined;
      // Onceden sonuc veren sorgunun bosalmasi da gerilemedir.
      if (x === null || x === undefined) continue;
      const after_ = y ?? (BENCHMARK_DIRECTIONS[metric] === "higher" ? 0 : x);
      const worse = BENCHMARK_DIRECTIONS[metric] === "higher" ? x - after_ : after_ - x;
      if (worse > 1e-9) failures.push({ scope: row.id, metric, baseline: x, current: after_ });
    }
  }
  return failures;
}
