/**
 * Salt okunur benchmark kosusundan (BENCH_OUT) PR kapisinin dondurulmus urun setini yazar.
 *   node --experimental-transform-types --no-warnings scripts/build-search-gate-fixture.ts run.json
 * Yalniz urun basligi, magaza adi ve fiyat girer; kisisel veri ve sorgu gecmisi yoktur.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { frozenCatalogFrom } from "../src/search/eval/benchmark/gate.ts";
import { BENCHMARK_QUERIES } from "../src/search/eval/benchmark/queries.ts";
import type { BenchmarkRun } from "../src/search/eval/benchmark/report.ts";

const input = process.argv[2];
if (!input) {
  console.error("kullanim: build-search-gate-fixture.ts <benchmark-run.json>");
  process.exit(2);
}
const run = JSON.parse(readFileSync(input, "utf8")) as BenchmarkRun;
const catalog = frozenCatalogFrom(run, BENCHMARK_QUERIES);
const out = new URL("../src/search/eval/benchmark/fixtures/frozen-catalog.json", import.meta.url);
writeFileSync(out, `${JSON.stringify(catalog, null, 1)}\n`);
console.log(`${catalog.products.length} urun yazildi`);
