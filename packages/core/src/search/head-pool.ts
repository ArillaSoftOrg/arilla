/**
 * Bas isim aday havuzu gece isi (karar 0236, migration 0130). Istek yolu havuzu yalniz OKUR (kural 2).
 *
 * Anahtar uyumu: kurucu her terim icin GERCEK arama yolunu (`searchWithFallback`, salt okunur) arama
 * izinde kosar; iz, istek yolunun kullandigi tek slotlu bas isim kosulunu ve anahtarini kaydeder
 * (`noteHeadPoolSlot`). Havuz bu kosulla kurulur; boylece kurucu ile istek yolunun anahtari tanim
 * geregi aynidir (slot uretimi taklit edilmez).
 *
 * Model ve ucretli cagri yok. Kisisel veri yok: terimler katalog sozlugunden ve zaten suzulmus
 * toplu sorgu metinlerinden (`search_query_day`) gelir; yalniz tek kelimelik, sik olanlar.
 */
import type { Database, JobRunTrigger } from "@arilla/db";
import { sql } from "drizzle-orm";
import { withJobRun } from "../ops/job-run.ts";
import { createSeedAliasSource } from "./fallback/aliases.ts";
import { searchWithFallback } from "./fallback/pipeline.ts";
import { createPostgresSearchProvider } from "./fallback/postgres-provider.ts";
import { peekQuery } from "./query-resolution.ts";
import { type HeadPoolSlot, withSearchStageTrace } from "./stage-trace.ts";
import { headPoolCondition, headPoolSelect } from "./text-match.ts";

/** Bolum basina havuz boyutu: aday siniri (1000) + istek filtreleriyle elenme payi. */
export const HEAD_POOL_SIZE = 2000;

export interface HeadPoolTermOptions {
  days?: number;
  minSearches?: number;
  limit?: number;
  /** Plan A-2: ek tek kelimelik terimler (or. benchmark tur sorgulari); once gelir. */
  extraTerms?: readonly string[];
}

/** Gece isi gunlugu icin hata ozeti: sinif, SQLSTATE ve kisa mesaj (kisisel veri yok; terimler katalog). */
export function headPoolErrorSummary(error: unknown): string {
  if (!(error instanceof Error)) return "unknown";
  const cause = (error as { cause?: { code?: unknown; message?: unknown } }).cause;
  const own = (error as { code?: unknown }).code;
  const code = typeof cause?.code === "string" ? cause.code : typeof own === "string" ? own : "-";
  const message = typeof cause?.message === "string" ? cause.message : error.message;
  return `${error.name} ${code} ${message.replace(/\s+/g, " ").slice(0, 160)}`;
}

/**
 * Havuz terimleri: ek terimler (benchmark), son `days` gunun tek kelimelik, en az `minSearches` kez
 * aranan sorgulari, sozlugun tek kelimelik kategori yuzeyleri ve facet profili olan kategorilerin
 * tek kelimelik adlari (plan A-2). Rakam iceren ya da 3 harften kisa terim alinmaz.
 */
export async function headPoolTerms(
  db: Database,
  options: HeadPoolTermOptions = {},
): Promise<string[]> {
  const days = Math.max(1, Math.floor(options.days ?? 30));
  const minSearches = Math.max(1, Math.floor(options.minSearches ?? 2));
  const limit = Math.min(2000, Math.max(1, Math.floor(options.limit ?? 400)));
  const rows = await db.execute<{ term: string }>(sql`
    WITH q AS (
      SELECT query_norm AS term, sum(searches)::int AS n
        FROM search_query_day
       WHERE day >= (now() AT TIME ZONE 'UTC')::date - ${days}::int
         AND query_norm !~ '\\s' AND query_norm !~ '[0-9]' AND char_length(query_norm) BETWEEN 3 AND 40
       GROUP BY 1 HAVING sum(searches) >= ${minSearches}
    ),
    l AS (
      SELECT DISTINCT lower(surface) AS term, 0 AS n FROM lexicon
       WHERE kind = 'category' AND surface !~ '\\s' AND surface !~ '[0-9]'
         AND char_length(surface) BETWEEN 3 AND 40
    ),
    -- Plan A-2: facet profili olan (yeterli urunlu) kategorilerin tek kelimelik adlari.
    f AS (
      SELECT DISTINCT lower(c.name) AS term, 0 AS n
        FROM category c JOIN category_facet_profile p ON p.category_id = c.id
       WHERE c.name !~ '\\s' AND c.name !~ '[0-9]' AND char_length(c.name) BETWEEN 3 AND 40
    )
    SELECT term FROM (SELECT term, max(n) AS n
                        FROM (SELECT * FROM q UNION ALL SELECT * FROM l UNION ALL SELECT * FROM f) u
                      GROUP BY term) t
     ORDER BY n DESC, term
     LIMIT ${limit}
  `);
  const extra = (options.extraTerms ?? [])
    .map((term) => term.trim().toLocaleLowerCase("tr-TR"))
    .filter((term) => term.length >= 2 && term.length <= 40 && !/\s/.test(term));
  return [...new Set([...extra, ...rows.rows.map((row) => row.term)])].slice(0, limit);
}

/** Bir terim icin istek yolunun kullandigi tek slotlu bas isim kosulu (yoksa bos). Salt okunur. */
export async function headPoolSlotsFor(db: Database, term: string): Promise<HeadPoolSlot[]> {
  const { trace } = await withSearchStageTrace(async () => {
    const { parsed } = await peekQuery(db, term);
    await searchWithFallback(
      createPostgresSearchProvider(db, { statementTimeoutMs: 60_000 }),
      { parsed: { ...parsed, sort: "balanced" }, sort: "balanced", page: 1, pageSize: 24 },
      { aliases: createSeedAliasSource() },
    );
  });
  return trace.headPoolSlots;
}

export interface HeadPoolBuildResult {
  key: string;
  sizeTry: number;
  sizeForeign: number;
}

/**
 * Bir kosulun havuzunu yeniler: eski satirlar silinir, iki bolum kalite sirali yazilir, anahtar
 * satiri (kosul metni, boyut, zaman) guncellenir. Tek islem; ifade basina `statementTimeoutMs`.
 */
export async function buildHeadPool(
  db: Database,
  term: string,
  slot: HeadPoolSlot,
  options: { size?: number; statementTimeoutMs?: number } = {},
): Promise<HeadPoolBuildResult> {
  const size = Math.max(1, Math.floor(options.size ?? HEAD_POOL_SIZE));
  const timeout = String(Math.max(1000, Math.floor(options.statementTimeoutMs ?? 120_000)));
  return db.transaction(async (raw) => {
    const tx = raw as unknown as Database;
    await tx.execute(sql`SELECT set_config('statement_timeout', ${timeout}, true),
                                set_config('enable_seqscan', 'off', true),
                                set_config('jit', 'off', true)`);
    await tx.execute(sql`
      INSERT INTO search_head_pool_key (key_hash, term, condition, built_at)
      VALUES (${slot.key}, ${term.slice(0, 120)}, ${headPoolCondition(slot.slot, slot.lookup).slice(0, 2000)}, now())
      ON CONFLICT (key_hash) DO UPDATE SET term = EXCLUDED.term, condition = EXCLUDED.condition
    `);
    await tx.execute(sql`DELETE FROM search_head_pool WHERE key_hash = ${slot.key}`);
    const sizes: number[] = [];
    for (const part of [0, 1] as const) {
      const inserted = await tx.execute(sql`
        INSERT INTO search_head_pool (key_hash, part, rank, product_id)
        SELECT ${slot.key}, ${part}, row_number() OVER ()::int, s.id
          FROM (${headPoolSelect(slot.slot, slot.lookup, part, size, slot.demotedPattern ?? null)}) s
      `);
      sizes.push(inserted.rowCount ?? 0);
    }
    await tx.execute(sql`
      UPDATE search_head_pool_key
         SET size_try = ${sizes[0] ?? 0}, size_foreign = ${sizes[1] ?? 0}, built_at = now()
       WHERE key_hash = ${slot.key}
    `);
    return { key: slot.key, sizeTry: sizes[0] ?? 0, sizeForeign: sizes[1] ?? 0 };
  });
}

export interface HeadPoolRunResult {
  terms: number;
  built: number;
  skipped: number;
  failed: number;
}

/** `job_run.job` ve yonetim is listesi anahtari (`KNOWN_JOBS`). */
export const HEAD_POOL_JOB = "head_pool";

/**
 * Gece kosusu `job_run` kaydiyla: en az bir terim hata verirse `partial`, hic havuz kurulamazsa
 * `failed`. Ayrinti yalniz sayilardir.
 */
export async function runHeadPoolJob(
  db: Database,
  trigger: JobRunTrigger,
  options: HeadPoolTermOptions & { size?: number; deadlineMs?: number } = {},
): Promise<HeadPoolRunResult> {
  return withJobRun(
    db,
    HEAD_POOL_JOB,
    trigger,
    () => runHeadPoolBuild(db, options),
    (result) => ({
      status:
        result.built === 0 && result.terms > 0
          ? "failed"
          : result.failed > 0
            ? "partial"
            : "success",
      detail: { ...result },
    }),
  );
}

/** Gece kosusu: terimler -> kosullar -> havuzlar. Bir terimin hatasi digerlerini durdurmaz. */
export async function runHeadPoolBuild(
  db: Database,
  options: HeadPoolTermOptions & { size?: number; deadlineMs?: number } = {},
): Promise<HeadPoolRunResult> {
  const deadline = Date.now() + Math.max(60_000, options.deadlineMs ?? 45 * 60_000);
  const terms = await headPoolTerms(db, options);
  const result: HeadPoolRunResult = { terms: terms.length, built: 0, skipped: 0, failed: 0 };
  const seen = new Set<string>();
  for (const term of terms) {
    if (Date.now() > deadline) break;
    try {
      const slots = await headPoolSlotsFor(db, term);
      const slot = slots[0];
      if (!slot || seen.has(slot.key)) {
        result.skipped += 1;
        continue;
      }
      seen.add(slot.key);
      await buildHeadPool(db, term, slot, { ...(options.size ? { size: options.size } : {}) });
      result.built += 1;
    } catch (error) {
      result.failed += 1;
      console.error("[head-pool] term failed", headPoolErrorSummary(error));
    }
  }
  return result;
}
