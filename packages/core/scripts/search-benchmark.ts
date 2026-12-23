/**
 * Arama benchmark'i (plan F-1): katmanli sorgu setinde alaka, urun turu, sizinti, sifir
 * sonuc, zaman asimi ve gecikme. Uretimde guvenli, dusuk yuk (search-probe ile ayni kalip).
 *
 * Guvenlik:
 * - Oturum `default_transaction_read_only=on` ile acilir ve dogrulanir (`readOnlyUrl`).
 * - Tek baglanti, sorgular ardisik, aralarinda `BENCH_DELAY_MS` (varsayilan 500) bekleme.
 * - Yargi istemcide, donen kart basliklarinda (judge.ts): katalogu tarayan ek sorgu YOK.
 * - Ucretli model cagrisi yok: IntentV2 (Gemini) ve yazim normalizasyonu bu olcume girmez.
 *   Sohbet yolu (`searchByIntent`) uretimdeki gibi anlamsal sunumu calistirir
 *   (`SEMANTIC_SEARCH_MODE=on` iken kendi BGE-M3 servisimiz, ucretsiz); ana sayfa yolu
 *   yalniz METIN hattidir. Salt okunur oturumda hicbir yazim (sayac, api_usage) yapilamaz.
 *
 * Yollar:
 * - `home`: ana sayfa `/?q=` metin yolu (`peekQuery` + yazim duzeltme + kategori dogrulama + `searchWithFallback` + anlamsal sunum, 15 sn sinir; IntentV2 yok).
 *   Sayfa 50 kart (recall@50 icin; urunde 24).
 * - `chat`: sohbetin katalog yolu (`searchByIntent`, yorumlanmamis niyet, 30 kart).
 *
 * Calistirma (yerel, uzak ya da web konteynerinde `/app/tools/search-benchmark.mjs`):
 *   DATABASE_URL=... node --experimental-transform-types --no-warnings scripts/search-benchmark.ts
 * Ortam: BENCH_ROUNDS (2; tur 1 soguk, sonrakiler sicak), BENCH_DELAY_MS, BENCH_PATHS
 * ("home,chat"), BENCH_SPLIT (all | dev | holdout), BENCH_IDS ("," ile kimlikler),
 * BENCH_OUT (JSON dosyasi), BENCH_JSON=1 (sonda tek satir JSON), BENCH_CODE_REF.
 * Karsilastirma (veritabanisiz): BENCH_COMPARE=onceki.json,sonraki.json [BENCH_COMPARE_SPLIT=dev].
 *
 * Asama kirilimi (F0a): BENCH_STAGES=1 her calismayi arama izinde (`stage-trace.ts`) kosar:
 * havuz bekleme + BEGIN, slot arama, ana ifade, baslangic fiyati, `search()` cagri sayisi, aday
 * siniri ve denenen fallback adimlari. BENCH_EXPLAIN=1 (STAGES'i de acar) ana ifadeyi ayni islemde
 * `EXPLAIN (ANALYZE, BUFFERS)` ile bir kez daha kosar: aday / teklif / kalan payi. EXPLAIN
 * satirin `ms`'sini sisirir; gecikme tabani EXPLAIN'siz ayri kosudan okunur. EXPLAIN de salt
 * okunur oturumda calisir (yazim yok).
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createDatabase, type Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { emptyIntent } from "../src/chat/intent.ts";
import { CHAT_RESULT_LIMIT, searchByIntent } from "../src/chat/search-adapter.ts";
import {
  compileJudge,
  filterSatisfied,
  splitForQuery,
} from "../src/search/eval/benchmark/judge.ts";
import { readManifest } from "../src/search/eval/benchmark/manifest.ts";
import { BENCHMARK_DATASET_NAME, BENCHMARK_QUERIES } from "../src/search/eval/benchmark/queries.ts";
import {
  BENCHMARK_FORMAT,
  type BenchmarkPath,
  type BenchmarkRow,
  type BenchmarkRun,
  compareBenchmarks,
  type GroupSummary,
  noiseFloor,
  qualityGate,
  type StageBreakdown,
  summarizeRun,
  summarizeStages,
} from "../src/search/eval/benchmark/report.ts";
import { createSeedAliasSource } from "../src/search/fallback/aliases.ts";
import { searchWithFallback } from "../src/search/fallback/pipeline.ts";
import {
  createPostgresSearchProvider,
  TEXT_SEARCH_TIMEOUT_MS,
} from "../src/search/fallback/postgres-provider.ts";
import { peekQuery } from "../src/search/query-resolution.ts";
import { prepareSearchFilters, serveSemantic } from "../src/search/search-domain.ts";
import { normalizeParsedForSearch } from "../src/search/spelling/apply.ts";
import {
  type SearchStageTrace,
  stageTotals,
  withSearchStageTrace,
} from "../src/search/stage-trace.ts";
import { readOnlyUrl } from "./read-only-url.ts";

const HOME_PAGE_SIZE = 50;

const env = (name: string, fallback: string): string => process.env[name]?.trim() || fallback;
const num = (name: string, fallback: number): number => {
  const value = Number(env(name, String(fallback)));
  return Number.isFinite(value) && value >= 0 ? value : fallback;
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Kayda yalniz arama bayraklari girer; gizli olabilecek adlar atilir. */
export function searchFlags(source: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (!/^(SEARCH_|SEMANTIC_SEARCH_|QUERY_|CHAT_|GEMINI_REALTIME_ENABLED$)/.test(key)) continue;
    if (/(KEY|TOKEN|SECRET|PASSWORD|URL|USERS|SALT)/.test(key) || value === undefined) continue;
    out[key] = value;
  }
  return out;
}

interface Timed<T> {
  ms: number;
  value?: T;
  error?: string;
}

async function timed<T>(fn: () => Promise<T>): Promise<Timed<T>> {
  const start = performance.now();
  try {
    const value = await fn();
    return { ms: Math.round(performance.now() - start), value };
  } catch (error) {
    const e = error as {
      name?: string;
      code?: string;
      cause?: { code?: string };
      message?: string;
    };
    const code = e.cause?.code ?? e.code;
    const isTimeout = code === "57014" || e.name === "IntentSearchTimeoutError";
    return {
      ms: Math.round(performance.now() - start),
      error: isTimeout ? "timeout" : (code ?? e.name ?? "error"),
    };
  }
}

interface Card {
  productId: number;
  title: string;
  brandName: string | null;
  minPrice: number | null;
  merchantName?: string | null;
}

interface RunResult {
  cards: Card[];
  mode: string;
  stage: string;
  stagesTried: string[];
  /** Bir arama adimi zaman asimina ugradi: sonuc eksik olabilir (bos ise "gercek sifir" DEGIL). */
  truncated: boolean;
}

/**
 * Zaman asimina ugrayip bos donen arama gercek "sonuc yok" sayilmaz: sohbetteki `classifySearchOutcome`
 * ile ayni sinif ("timeout"), benchmarkta zaman asimi olarak sayilir (karar 0305).
 */
function failIfTruncatedEmpty(mode: string, truncated: boolean): void {
  if (mode === "empty" && truncated) {
    throw Object.assign(new Error("truncated empty outcome"), { name: "IntentSearchTimeoutError" });
  }
}

/** Iz -> satir kirilimi; plan ozetleri ayni istekteki ifadelerin toplamidir. */
export function toStageBreakdown(trace: SearchStageTrace, stagesTried: string[]): StageBreakdown {
  const totals = stageTotals(trace);
  const sum = (f: (p: SearchStageTrace["plans"][number]) => number | null) =>
    trace.plans.reduce((acc, plan) => acc + (f(plan) ?? 0), 0);
  return {
    acquireMs: totals.db_acquire ?? 0,
    lookupsMs: totals.lookups ?? 0,
    statementMs: totals.statement ?? 0,
    startingFromMs: totals.starting_from ?? 0,
    searchCalls: trace.searchCalls,
    capped: trace.capped,
    stagesTried,
    ...(trace.plans.length > 0
      ? {
          plan: {
            candidatesMs: Math.round(sum((p) => p.candidatesMs)),
            candidates: sum((p) => p.candidates),
            offersMs: trace.plans.every((p) => p.offersMs === null)
              ? null
              : Math.round(sum((p) => p.offersMs)),
            restMs: Math.round(sum((p) => p.restMs)),
          },
        }
      : {}),
  };
}

async function runHome(db: Database, query: string): Promise<RunResult> {
  const { parsed } = await peekQuery(db, query);
  // Ana sayfa yolu (`apps/web/app/lib/search/text-search-results.tsx`) ile ayni adimlar: yazim duzeltme
  // (0172, bayrak), metin kategorisi dogrulama (0190), metin aramasi, anlamsal sunum (0190, bayrak).
  // IntentV2 (0171) BILEREK yok: model cagrisi yapar; benchmark model cagirmaz.
  const searchParsed = await prepareSearchFilters(db, await normalizeParsedForSearch(db, parsed));
  const lexical = await searchWithFallback(
    createPostgresSearchProvider(db, { statementTimeoutMs: TEXT_SEARCH_TIMEOUT_MS }),
    {
      parsed: { ...searchParsed, sort: "balanced" },
      sort: "balanced",
      page: 1,
      pageSize: HOME_PAGE_SIZE,
    },
    { aliases: createSeedAliasSource() },
  );
  const { outcome } = await serveSemantic(db, searchParsed, lexical, { page: 1, sort: "balanced" });
  failIfTruncatedEmpty(outcome.mode, outcome.trace.truncated);
  return {
    truncated: outcome.trace.truncated,
    cards: outcome.items as Card[],
    mode: outcome.mode,
    stage: outcome.mode === "empty" ? "empty" : outcome.trace.stage,
    stagesTried: [...outcome.trace.stagesTried],
  };
}

async function runChat(db: Database, query: string): Promise<RunResult> {
  const result = await searchByIntent(db, emptyIntent(query));
  failIfTruncatedEmpty(result.outcome.mode, result.outcome.trace.truncated);
  return {
    truncated: result.outcome.trace.truncated,
    cards: result.outcome.items as Card[],
    mode: result.outcome.mode,
    stage: result.outcome.mode === "empty" ? "empty" : result.outcome.trace.stage,
    stagesTried: [...result.outcome.trace.stagesTried],
  };
}

function pct(value: number | null): string {
  return value === null ? "  -  " : `${(value * 100).toFixed(1).padStart(5)}`;
}

function line(label: string, g: GroupSummary): string {
  return [
    label.padEnd(16),
    `n=${String(g.queries).padStart(3)}`,
    `P@5 ${pct(g.p5)}`,
    `P@10 ${pct(g.p10)}`,
    `nDCG ${pct(g.ndcg10)}`,
    `MRR ${pct(g.mrr)}`,
    `R@10 ${pct(g.recall10)}`,
    `R@50 ${pct(g.recall50)}`,
    `tur ${pct(g.typeAcc10)}`,
    `sizinti ${pct(g.leak10)}`,
    `filtre ${pct(g.filterAcc10)}`,
    `P@30 ${pct(g.p30)}`,
    `birincil ${pct(g.primary10)}`,
    `ikincil ${pct(g.secondary10)}`,
    `gNDCG ${pct(g.gndcg10)}`,
    `ihlal ${pct(g.violation10)}`,
    `mukerrer ${pct(g.dup30)}`,
    `sifir ${pct(g.zeroRate)}`,
    `zaman_asimi ${pct(g.timeoutRate)}`,
    `p50/p95/p99 ${g.latencyMs.p50 ?? "-"}/${g.latencyMs.p95 ?? "-"}/${g.latencyMs.p99 ?? "-"} ms`,
  ].join("  ");
}

export function printSummary(run: BenchmarkRun): void {
  const summary = summarizeRun(run);
  for (const path of ["home", "chat"] as const) {
    const s = summary[path];
    if (!s) continue;
    console.log(`\n== ${path} ==`);
    console.log(line("tum", s.all));
    if (s.dev.queries > 0) console.log(line("dev", s.dev));
    if (s.validation.queries > 0) console.log(line("validation", s.validation));
    if (s.holdout.queries > 0) console.log(line("holdout", s.holdout));
    if (s.regression.queries > 0) console.log(line("regression", s.regression));
    for (const [category, group] of Object.entries(s.byCategory)) {
      if (group) console.log(line(`  [${category}]`, group));
    }
    for (const [label, table] of [
      ["magaza", s.byMerchant],
      ["urun dili", s.byLanguage],
    ] as const) {
      for (const [key, slice] of Object.entries(table)) {
        console.log(`  ${label} ${key}: ${slice.cards} kart, birincil ${pct(slice.primary)}`);
      }
    }
    for (const [cls, group] of Object.entries(s.byClass)) {
      if (group) console.log(line(`  ${cls}`, group));
    }
    for (const [round, l] of Object.entries(s.latencyByRound)) {
      console.log(`  tur ${round} gecikme p50/p95/p99: ${l.p50}/${l.p95}/${l.p99} ms`);
    }
    const stages = summarizeStages(run.rows.filter((row) => row.path === path));
    if (stages) {
      const p = (x: { p50: number | null; p95: number | null; p99: number | null }) =>
        `${x.p50 ?? "-"}/${x.p95 ?? "-"}/${x.p99 ?? "-"}`;
      console.log(`  asamalar (n=${stages.rows}, p50/p95/p99 ms):`);
      console.log(
        `    baglanti ${p(stages.acquireMs)} | slot ${p(stages.lookupsMs)} | ifade ${p(stages.statementMs)} | baslangic fiyati ${p(stages.startingFromMs)}`,
      );
      console.log(
        `    ifade: sinir dolu ${p(stages.statementMsCapped)} | dolmamis ${p(stages.statementMsUncapped)}`,
      );
      if (stages.candidatesMs.p50 !== null) {
        console.log(
          `    plan: aday ${p(stages.candidatesMs)} | teklif ${stages.offersMs.p50 === null ? "satir ici (kalan icinde)" : p(stages.offersMs)} | kalan ${p(stages.restMs)} | aday sayisi ${p(stages.candidates)}`,
        );
      }
      console.log(
        `    aday siniri dolu ${pct(stages.cappedRate)} | fallback ${pct(stages.fallbackRate)} | ort. search() ${stages.meanSearchCalls.toFixed(2)}`,
      );
    }
  }
}

function compareFiles(spec: string): number {
  const [a, b] = spec.split(",").map((part) => part.trim());
  if (!a || !b) {
    console.error("BENCH_COMPARE=onceki.json,sonraki.json bekleniyor");
    return 2;
  }
  const before = JSON.parse(readFileSync(a, "utf8")) as BenchmarkRun;
  const after = JSON.parse(readFileSync(b, "utf8")) as BenchmarkRun;
  const split = env("BENCH_COMPARE_SPLIT", "dev") as "all" | "dev" | "validation" | "holdout";
  let regressed = false;
  for (const path of ["home", "chat"] as const) {
    const changes = compareBenchmarks(before, after, { path, split });
    if (changes.length === 0) continue;
    console.log(`\n== ${path} (${split}, ortak havuz) ==`);
    for (const c of changes) {
      regressed ||= c.regressed;
      console.log(
        `${c.metric.padEnd(12)} ${c.baseline.toFixed(3)} -> ${c.current.toFixed(3)} (${c.delta >= 0 ? "+" : ""}${c.delta.toFixed(3)})${c.regressed ? "  GERILEDI" : ""}`,
      );
    }
  }
  // BENCH_NOISE=a.json,b.json: ayni girdiyle iki kosu; tolerans olculen farkin altina inmez.
  const gatePath = env("BENCH_GATE_PATH", "chat") as BenchmarkPath;
  const [n1, n2] = (process.env.BENCH_NOISE ?? "").split(",").map((part) => part.trim());
  const read = (file: string) => JSON.parse(readFileSync(file, "utf8")) as BenchmarkRun;
  const failures = qualityGate(before, after, gatePath, {
    latency: true,
    ...(n1 && n2 ? { noise: noiseFloor(read(n1), read(n2), gatePath) } : {}),
  });
  console.log(`\nkalite kapisi: ${failures.length === 0 ? "GECTI" : `${failures.length} ihlal`}`);
  for (const f of failures) {
    console.log(`  ${f.scope} ${f.metric} ${f.baseline.toFixed(3)} -> ${f.current.toFixed(3)}`);
  }
  return regressed || failures.length > 0 ? 1 : 0;
}

async function main(): Promise<number> {
  const compare = process.env.BENCH_COMPARE?.trim();
  if (compare) return compareFiles(compare);

  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL tanimli degil");
    return 2;
  }
  process.env.DATABASE_APPLICATION_NAME = "arilla-search-benchmark";
  process.env.DATABASE_POOL_MAX = "1";
  const db = createDatabase(readOnlyUrl(url));
  const ro = await db.execute<{ ro: string }>(
    sql`SELECT current_setting('default_transaction_read_only') AS ro`,
  );
  if (ro.rows[0]?.ro !== "on") {
    console.error("oturum salt okunur DEGIL: olcum baslatilmaz");
    return 2;
  }

  const rounds = Math.max(1, Math.floor(num("BENCH_ROUNDS", 2)));
  const explain = process.env.BENCH_EXPLAIN === "1";
  const stagesOn = explain || process.env.BENCH_STAGES === "1";
  const delay = num("BENCH_DELAY_MS", 500);
  const paths = env("BENCH_PATHS", "home,chat")
    .split(",")
    .map((p) => p.trim())
    .filter((p): p is BenchmarkPath => p === "home" || p === "chat");
  const splitFilter = env("BENCH_SPLIT", "all");
  const ids = process.env.BENCH_IDS?.split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const queries = BENCHMARK_QUERIES.filter(
    (query) =>
      (splitFilter === "all" || splitForQuery(query) === splitFilter) &&
      (!ids || ids.includes(query.id)),
  );

  const estimate = await db.execute<{ n: string | null }>(
    sql`SELECT reltuples::bigint::text AS n FROM pg_class WHERE relname = 'product'`,
  );
  console.log(
    `salt okunur oturum OK | ${queries.length} sorgu x ${rounds} tur x ${paths.join("+")} | ${delay} ms ara`,
  );

  // Uretim korumasi: baska etkin sorgu cokken bekle (gercek kullanicinin onune gecme).
  const maxActive = num("BENCH_MAX_ACTIVE", 3);
  let throttledMs = 0;
  const waitForQuiet = async () => {
    for (;;) {
      const busy = await db.execute<{ n: string }>(
        sql`SELECT count(*)::text AS n FROM pg_stat_activity
             WHERE state = 'active' AND datname = current_database()
               AND application_name <> 'arilla-search-benchmark'`,
      );
      if (Number(busy.rows[0]?.n ?? 0) <= maxActive) return;
      throttledMs += 2000;
      await sleep(2000);
    }
  };

  const rows: BenchmarkRow[] = [];
  for (let round = 1; round <= rounds; round++) {
    for (const query of queries) {
      const judge = compileJudge(query);
      for (const path of paths) {
        await waitForQuiet();
        const runOnce = () => (path === "home" ? runHome(db, query.q) : runChat(db, query.q));
        let trace: SearchStageTrace | undefined;
        const r = await timed(async () => {
          if (!stagesOn) return runOnce();
          const traced = await withSearchStageTrace(runOnce, { explain });
          trace = traced.trace;
          return traced.value;
        });
        rows.push({
          id: query.id,
          class: query.class,
          ...(query.category ? { category: query.category } : {}),
          split: splitForQuery(query),
          absent: query.absent ?? false,
          path,
          round,
          ms: r.ms,
          ...(r.error ? { error: r.error } : {}),
          ...(r.value ? { mode: r.value.mode, stage: r.value.stage } : {}),
          ...(r.value?.truncated ? { truncated: true } : {}),
          cards: (r.value?.cards ?? []).map((card) => {
            const filterOk = filterSatisfied(query, card.minPrice);
            return {
              productId: card.productId,
              ...judge({ title: card.title, brandName: card.brandName }),
              title: card.title,
              merchant: card.merchantName ?? null,
              priceKurus: card.minPrice,
              ...(filterOk === null ? {} : { filterOk }),
            };
          }),
          ...(trace ? { stages: toStageBreakdown(trace, r.value?.stagesTried ?? []) } : {}),
        });
        await sleep(delay);
      }
    }
    console.log(`tur ${round} bitti (${rows.length} satir)`);
  }

  const queriesSha256 = createHash("sha256").update(JSON.stringify(queries)).digest("hex");
  const publishedProducts = estimate.rows[0]?.n ? Number(estimate.rows[0].n) : null;
  const run: BenchmarkRun = {
    meta: {
      manifest: await readManifest(db, {
        kind: "live",
        gitCommit: env("BENCH_GIT_SHA", "unknown"),
        catalog: { fixtureSha256: null, publishedProducts },
        queriesSha256,
      }),
      throttledMs,
      format: BENCHMARK_FORMAT,
      createdAt: new Date().toISOString(),
      codeRef: env("BENCH_CODE_REF", "unknown"),
      flags: searchFlags(process.env),
      dataset: {
        name: BENCHMARK_DATASET_NAME,
        queries: queries.length,
        sha256: queriesSha256,
      },
      rounds,
      pageSize: { home: HOME_PAGE_SIZE, chat: CHAT_RESULT_LIMIT },
      catalog: { publishedProducts },
    },
    rows,
  };
  printSummary(run);
  const out = process.env.BENCH_OUT?.trim();
  if (out) writeFileSync(out, JSON.stringify(run));
  if (process.env.BENCH_JSON === "1") console.log(JSON.stringify(run));
  return 0;
}

const entry = process.argv[1] ?? "";
if (import.meta.url === pathToFileURL(entry).href || entry.endsWith("search-benchmark.mjs")) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
