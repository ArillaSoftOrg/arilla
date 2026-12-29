/**
 * Tur uygunlugunun (karar 0351) veritabani tarafi: kategori agaci + `lexicon` surec ici onbellekten okunur,
 * istek basina ek model cagrisi yoktur. Geri alma: `SEARCH_TYPE_FIT=off`.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { loadLexiconCached } from "./lexicon-cache.ts";
import { buildTaxonomy, type Taxonomy, type TypeProfile, typeProfile } from "./type-fit.ts";
import type { QueryObject } from "./types.ts";

export const TAXONOMY_TTL_MS = 10 * 60_000;
let cached: { at: number; value: Taxonomy } | null = null;

export function resetTaxonomyCache(): void {
  cached = null;
}

export function isTypeFitEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env.SEARCH_TYPE_FIT?.trim().toLowerCase() !== "off";
}

export async function loadTaxonomy(db: Database, now: () => number = Date.now): Promise<Taxonomy> {
  if (cached && now() - cached.at < TAXONOMY_TTL_MS) return cached.value;
  const nodes = await db.execute<{ id: string; path: string; name: string }>(
    sql`SELECT id::text AS id, path, name FROM category`,
  );
  const value = buildTaxonomy(
    nodes.rows.map((row) => ({ ...row, id: Number(row.id) })),
    await loadLexiconCached(db),
  );
  // Bos agac (yeni kurulum) onbellege yazilmaz: kategoriler gelince hemen gorulur.
  if (nodes.rows.length > 0) cached = { at: now(), value };
  return value;
}

export interface QueryTypeFit {
  profile: TypeProfile;
  taxonomy: Taxonomy;
}

/**
 * Sorgunun tur denetimi; kapaliysa ya da tur taninmiyorsa `null`. Ayristirilmis kalan metin kullanilir:
 * "500 tl altı kazak" sorgusunda fiyat sozleri tur degildir.
 */
export async function queryTypeFit(
  db: Database,
  query: Pick<QueryObject, "text" | "unparsed"> & Partial<Pick<QueryObject, "text_slots">>,
): Promise<QueryTypeFit | null> {
  const text = query.unparsed.trim() || query.text.trim();
  if (!isTypeFitEnabled() || text === "") return null;
  const taxonomy = await loadTaxonomy(db);
  const profile = typeProfile({ text, slots: query.text_slots ?? [] }, taxonomy);
  return profile ? { profile, taxonomy } : null;
}
