/**
 * Arama asama izi (F0a olcum altyapisi). YALNIZ olcum: arama davranisini, siralamayi ya da
 * zaman sinirlarini DEGISTIRMEZ.
 *
 * `withSearchStageTrace(fn)` cagrildiginda `fn` icindeki arama adimlari sure ve sayac yazar
 * (AsyncLocalStorage). Iz yoksa (uretim istek yolu) `recordSearchStage` / `timeSearchStage`
 * yalnizca `getStore()` bakar ve hicbir sey yazmaz; ek sorgu, log ya da tahsis yoktur.
 *
 * `explain: true` yalniz benchmark icindir: metin aramasinin ana ifadesi, gercek calismadan
 * SONRA ayni islemde `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` ile bir kez daha kosar ve plan
 * ozeti (`summarizeSearchPlan`) ize eklenir. Sonuc satirlari her zaman gercek calismadan gelir.
 *
 * Kisisel veri tasimaz: yalniz sabit asama adi, ms ve sayilar.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export const SEARCH_STAGE_NAMES = [
  /** `db.transaction` cagrisindan geri cagirimin baslamasina: havuzdan baglanti + BEGIN. */
  "db_acquire",
  /** Aday dallari icin slot arama tablosu cozumu (`resolveSlotLookups`). */
  "lookups",
  /** Metin aramasinin ana ifadesi (aday + teklif + skor + gorsel tekilligi + siralama). */
  "statement",
  /** Varyant baslangic fiyati isaretleme (`withStartingFrom`, ayri sorgu). */
  "starting_from",
] as const;
export type SearchStageName = (typeof SEARCH_STAGE_NAMES)[number];

/** EXPLAIN (ANALYZE) JSON planindan cikarilan yaklasik asama payi. */
export interface SearchPlanSummary {
  planningMs: number;
  executionMs: number;
  /** `CTE cand` dugumunun gercek toplam suresi (aday toplama; dallar + birlesim). */
  candidatesMs: number | null;
  /** `cand` satir sayisi (aday kumesi buyuklugu). */
  candidates: number | null;
  /** `CTE best_offer` dugumunun gercek toplam suresi (teklif secimi). */
  offersMs: number | null;
  /** Kalan: kapi, skor, gorsel tekilligi, siralama (`execution - aday - teklif`). */
  restMs: number | null;
  sharedHitBlocks: number;
  sharedReadBlocks: number;
}

export interface SearchStageSpan {
  name: SearchStageName;
  ms: number;
}

export interface SearchStageTrace {
  explain: boolean;
  spans: SearchStageSpan[];
  /** `search()` cagri sayisi (ayni istekte tekrarlanan arama). */
  searchCalls: number;
  /** Ana ifadelerden en az birinde aday siniri doldu mu. */
  capped: boolean;
  plans: SearchPlanSummary[];
  /** Karar 0236 gece isi: istek yolunun gercekten kullandigi tek slotlu bas isim kosullari. */
  headPoolSlots: HeadPoolSlot[];
}

export interface HeadPoolSlot {
  key: string;
  slot: string[];
  lookup: { brandIds: number[]; categoryIds: number[] } | undefined;
  /** Istek yolunun aksesuar kademesi deseni (0197); havuzda aksesuar sona alinir. */
  demotedPattern?: string | null;
}

const storage = new AsyncLocalStorage<SearchStageTrace>();

export function currentSearchStageTrace(): SearchStageTrace | undefined {
  return storage.getStore();
}

export async function withSearchStageTrace<T>(
  fn: () => Promise<T>,
  options: { explain?: boolean } = {},
): Promise<{ value: T; trace: SearchStageTrace }> {
  const trace: SearchStageTrace = {
    explain: options.explain ?? false,
    spans: [],
    searchCalls: 0,
    capped: false,
    plans: [],
    headPoolSlots: [],
  };
  const value = await storage.run(trace, fn);
  return { value, trace };
}

export function recordSearchStage(name: SearchStageName, ms: number): void {
  const trace = storage.getStore();
  if (trace) trace.spans.push({ name, ms: Math.round(ms) });
}

/** Iz yoksa `fn`i aynen cagirir; varsa suresini yazar (hata da aynen yayilir). */
export async function timeSearchStage<T>(name: SearchStageName, fn: () => Promise<T>): Promise<T> {
  if (!storage.getStore()) return fn();
  const start = performance.now();
  try {
    return await fn();
  } finally {
    recordSearchStage(name, performance.now() - start);
  }
}

export function noteSearchCall(): void {
  const trace = storage.getStore();
  if (trace) trace.searchCalls += 1;
}

export function noteSearchCapped(capped: boolean): void {
  const trace = storage.getStore();
  if (trace && capped) trace.capped = true;
}

/** Iz bir EXPLAIN istiyor mu (yalniz benchmark). */
export function searchExplainRequested(): boolean {
  return storage.getStore()?.explain === true;
}

export function notePlanSummary(summary: SearchPlanSummary): void {
  storage.getStore()?.plans.push(summary);
}

interface PlanNode {
  "Node Type"?: string;
  "Subplan Name"?: string;
  "CTE Name"?: string;
  "Actual Total Time"?: number;
  "Actual Rows"?: number;
  "Actual Loops"?: number;
  "Shared Hit Blocks"?: number;
  "Shared Read Blocks"?: number;
  Plans?: PlanNode[];
}

interface PlanRoot {
  Plan?: PlanNode;
  "Planning Time"?: number;
  "Execution Time"?: number;
}

function findCte(node: PlanNode | undefined, name: string): PlanNode | undefined {
  if (!node) return undefined;
  if (node["Subplan Name"] === `CTE ${name}`) return node;
  for (const child of node.Plans ?? []) {
    const hit = findCte(child, name);
    if (hit) return hit;
  }
  return undefined;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

/**
 * `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` ciktisini ozetler. Saf. CTE suresi PostgreSQL'in
 * raporladigi kapsayici dugum suresidir (yaklasik; tuketici dugumle ic ice sayilabilir), bu
 * yuzden `restMs` alt sinira kirpilir.
 */
export function summarizeSearchPlan(raw: unknown): SearchPlanSummary | null {
  const root = (Array.isArray(raw) ? raw[0] : raw) as PlanRoot | undefined;
  if (!root?.Plan) return null;
  const cand = findCte(root.Plan, "cand");
  const offers = findCte(root.Plan, "best_offer");
  const executionMs = root["Execution Time"] ?? 0;
  const loopsTime = (node: PlanNode | undefined) =>
    node ? (node["Actual Total Time"] ?? 0) * Math.max(1, node["Actual Loops"] ?? 1) : null;
  const candidatesMs = loopsTime(cand);
  const offersMs = loopsTime(offers);
  const rest =
    candidatesMs === null && offersMs === null
      ? null
      : Math.max(0, executionMs - (candidatesMs ?? 0) - (offersMs ?? 0));
  return {
    planningMs: round1(root["Planning Time"] ?? 0),
    executionMs: round1(executionMs),
    candidatesMs: candidatesMs === null ? null : round1(candidatesMs),
    candidates: cand ? (cand["Actual Rows"] ?? 0) * Math.max(1, cand["Actual Loops"] ?? 1) : null,
    offersMs: offersMs === null ? null : round1(offersMs),
    restMs: rest === null ? null : round1(rest),
    sharedHitBlocks: root.Plan["Shared Hit Blocks"] ?? 0,
    sharedReadBlocks: root.Plan["Shared Read Blocks"] ?? 0,
  };
}

/** Bir izdeki asama surelerinin toplami (ayni ad birden cok kez olabilir). */
export function stageTotals(trace: SearchStageTrace): Partial<Record<SearchStageName, number>> {
  const out: Partial<Record<SearchStageName, number>> = {};
  for (const span of trace.spans) out[span.name] = (out[span.name] ?? 0) + span.ms;
  return out;
}

/** Iz varsa (yalniz gece isi/benchmark) bas isim kosulunu kaydeder; yoksa hicbir sey yapmaz. */
export function noteHeadPoolSlot(slot: HeadPoolSlot): void {
  const trace = storage.getStore();
  if (trace && !trace.headPoolSlots.some((s) => s.key === slot.key)) trace.headPoolSlots.push(slot);
}
