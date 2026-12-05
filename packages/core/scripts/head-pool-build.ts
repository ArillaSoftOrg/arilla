/**
 * Bas isim aday havuzu kurucusu (karar 0236). Web imajinda `/app/tools/head-pool.mjs`.
 *
 * Yazar: `search_head_pool_key` / `search_head_pool` (yalniz bu iki tablo). Arama sonucunu
 * degistirmez; havuz yalniz `SEARCH_HEAD_POOL=on` iken okunur. Model ve ucretli cagri yoktur.
 *
 * Ortam:
 * - `POOL_TERMS`   "|" ile ayrilmis terimler (verilmezse sik sorgular + sozluk kategorileri)
 * - `POOL_LIMIT`   en cok terim (varsayilan 400), `POOL_SIZE` bolum basina urun (2000)
 * - `POOL_DAYS`, `POOL_MIN_SEARCHES` terim secimi (30 gun, en az 2 arama)
 * - `POOL_DEADLINE_MIN` kosu ust siniri dakika (45)
 * - `POOL_DRY=1`   yalniz terimleri ve anahtarlari yazdirir, YAZMAZ
 */
import { pathToFileURL } from "node:url";
import { createDatabase } from "@arilla/db";
import { BENCHMARK_QUERIES } from "../src/search/eval/benchmark/queries.ts";
import {
  buildHeadPool,
  HEAD_POOL_SIZE,
  headPoolErrorSummary,
  headPoolSlotsFor,
  headPoolTerms,
  runHeadPoolJob,
} from "../src/search/head-pool.ts";

/**
 * Plan A-2: benchmark'in tek kelimelik tur sorgulari (kisa, belirsiz, aksesuar, yazim hatasi). Yalniz
 * katalog terimi; kisisel veri yok. Sik sorgularin onune eklenir, boylece olculen sorgularin havuzu olur.
 */
const BENCHMARK_TERMS = BENCHMARK_QUERIES.filter(
  (item) => !item.absent && !/\s/.test(item.q.trim()),
).map((item) => item.q.trim());

const num = (name: string, fallback: number): number => {
  const value = Number(process.env[name]?.trim() || fallback);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

async function main(): Promise<number> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL tanimli degil");
    return 2;
  }
  process.env.DATABASE_APPLICATION_NAME = "arilla-head-pool";
  process.env.DATABASE_POOL_MAX = "1";
  const db = createDatabase(url);
  const size = num("POOL_SIZE", HEAD_POOL_SIZE);
  const explicit = process.env.POOL_TERMS?.split("|")
    .map((term) => term.trim())
    .filter(Boolean);
  const dry = process.env.POOL_DRY === "1";
  const started = Date.now();

  if (explicit || dry) {
    const terms =
      explicit ??
      (await headPoolTerms(db, {
        days: num("POOL_DAYS", 30),
        minSearches: num("POOL_MIN_SEARCHES", 2),
        limit: num("POOL_LIMIT", 400),
        extraTerms: BENCHMARK_TERMS,
      }));
    let built = 0;
    let failed = 0;
    for (const term of terms) {
      try {
        const slot = (await headPoolSlotsFor(db, term))[0];
        if (!slot) {
          console.log(`atla   ${term}`);
          continue;
        }
        if (dry) {
          console.log(`anahtar ${slot.key} ${term}`);
          continue;
        }
        const t0 = Date.now();
        const result = await buildHeadPool(db, term, slot, { size });
        built += 1;
        console.log(
          `kur    ${term} ${result.key} try=${result.sizeTry} yd=${result.sizeForeign} ${Date.now() - t0}ms`,
        );
      } catch (error) {
        // Bir terimin hatasi digerlerini durdurmaz; yalniz sinif adi (metin yok).
        failed += 1;
        console.log(`hata   ${term} ${headPoolErrorSummary(error)}`);
      }
    }
    console.log(
      `${terms.length} terim, ${built} havuz, ${failed} hata, ${Date.now() - started} ms${dry ? " (YAZILMADI)" : ""}`,
    );
    return failed > 0 ? 1 : 0;
  }

  // Zamanlayici `JOB_RUN_TRIGGER=cron` verir; elle kosu `manual` yazilir.
  const trigger = process.env.JOB_RUN_TRIGGER === "cron" ? "cron" : "manual";
  const result = await runHeadPoolJob(db, trigger, {
    days: num("POOL_DAYS", 30),
    minSearches: num("POOL_MIN_SEARCHES", 2),
    limit: num("POOL_LIMIT", 400),
    extraTerms: BENCHMARK_TERMS,
    size,
    deadlineMs: num("POOL_DEADLINE_MIN", 45) * 60_000,
  });
  console.log(
    `terim ${result.terms} | kurulan ${result.built} | atlanan ${result.skipped} | hata ${result.failed} | ${Date.now() - started} ms`,
  );
  return result.failed > 0 ? 1 : 0;
}

const entry = process.argv[1] ?? "";
if (import.meta.url === pathToFileURL(entry).href || entry.endsWith("head-pool.mjs")) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(error instanceof Error ? error.name : "error");
      process.exit(1);
    });
}
