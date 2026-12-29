/**
 * Kullanicinin acikca soyledigi nitelikler (karar 0346). Bir kelimeyi arama METNINDEN cikarmak, onu
 * eslestirme KRITERINDEN cikarmak degildir: genis aramadan gelen her urun, cikarilan her niteligi
 * (renk, form, malzeme...) kendi kaydinda kanitlamak zorundadir. Kanit yoksa urun GOSTERILMEZ.
 *
 * Kanit yalniz baslik, marka, katalog rengi ve normalize ozellik kaydidir (`product_attribute`).
 * Magaza aciklamasi kanit sayilmaz: "ile uyumlu", "degildir" gibi ifadeler yanlis pozitif uretir.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { wordsOf } from "../search/fallback/analyze.ts";
import type { LexiconEntry } from "../search/lexicon.ts";
import { colorSurfaces } from "../search/semantic/accessory-guard.ts";
import type { SearchIntent } from "./contract.ts";

/** Bir kriter: `alternatives`in EN AZ BIRI (tum kelimeleriyle) urunde gecmeli. */
export interface ExplicitCriterion {
  kind: "attribute" | "color" | "brand";
  /** Kullanicinin degeri (gosterim/test); eslesme `alternatives` uzerindendir. */
  value: string;
  alternatives: string[][];
}

export interface CriteriaEvidence {
  title: string;
  brandName: string | null;
  /** Katalog rengi ve normalize ozellik degerleri. */
  facts: readonly string[];
}

/** Secenek etiketinden sizan dolgu ("seyahat tipi"); kriterin parcasi degildir. */
const FILLER: ReadonlySet<string> = new Set(["tipi", "turu", "cesidi", "modeli", "renk", "renkli"]);
/** Evet/hayir degerleri: nitelik adinin kendisi aranir ("kablosuz: evet"). */
const AFFIRMATIVE: ReadonlySet<string> = new Set(["evet", "var", "true", "olsun"]);
/** Turkce ek toleransi. Olumsuzluk eki (-siz) ve serbest onek YOK: "deri" ile "derin" ayridir. */
const SUFFIXES: ReadonlySet<string> = new Set(
  "i u si su li lu lar ler lari leri den dan ten tan s".split(" "),
);

/**
 * Kullanim amaci nitelik degildir ("use_case: gaming"): modelin cikarimidir ve baslikta yazmaz.
 * Zorunlu kilmak dogru urunleri eler; amac arama metninde zaten durur.
 */
const PURPOSE_KEY = /^(use|usage|kullan|amac|performan|purpose|activity|aktivite)/;

/**
 * Ayni kavramin iki dildeki yuzeyleri ("sari" ~ "yellow", "deri" ~ "leather"). Renkler `lexicon`da
 * yoktur (uretimde yalniz `synonym` satirlari var); onlar arama hattinin ortak renk listesinden gelir.
 */
function surfacesOf(value: string, lexicon: readonly LexiconEntry[]): string[][] {
  const words = wordsOf(value).filter((word) => !FILLER.has(word));
  if (words.length === 0) return [];
  const key = words.join(" ");
  const out = new Map([[key, words]]);
  for (const color of colorSurfaces(key)) out.set(color, color.split(" "));
  const groups = new Set<string>();
  const facet = (entry: LexiconEntry) =>
    entry.kind === "color" ||
    entry.kind === "material" ||
    entry.kind === "style" ||
    entry.kind === "synonym";
  for (const entry of lexicon) {
    if (
      facet(entry) &&
      (wordsOf(entry.surface).join(" ") === key || wordsOf(entry.normalized).join(" ") === key)
    )
      groups.add(`${entry.kind}:${entry.normalized}`);
  }
  if (groups.size > 0) {
    for (const entry of lexicon) {
      if (!facet(entry) || !groups.has(`${entry.kind}:${entry.normalized}`)) continue;
      for (const text of [entry.surface, entry.normalized]) {
        const surface = wordsOf(text);
        if (surface.length > 0) out.set(surface.join(" "), surface);
      }
    }
  }
  return [...out.values()];
}

/**
 * Niyetin acik nitelikleri. `query` verilirse yalniz kullanicinin sozlerinde gecen nitelik alinir;
 * modelin ekledigi deger ("office_daily") kriter olmaz. Butce, beden ve dislama kesin SQL filtresidir.
 */
export function explicitCriteria(
  intent: Pick<SearchIntent, "attributes" | "colors"> & { query?: string },
  lexicon: readonly LexiconEntry[],
): ExplicitCriterion[] {
  const out: ExplicitCriterion[] = [];
  for (const [key, raw] of Object.entries(intent.attributes)) {
    if (PURPOSE_KEY.test(wordsOf(key.replace(/_/g, " ")).join(" "))) continue;
    const value = AFFIRMATIVE.has(wordsOf(raw).join(" ")) ? key.replace(/_/g, " ") : raw;
    const alternatives = surfacesOf(value, lexicon);
    if (alternatives.length === 0) continue;
    if (intent.query !== undefined) {
      const said = new Set(wordsOf(intent.query));
      if (!alternatives.some((words) => words.every((word) => hasWord(word, said)))) continue;
    }
    out.push({ kind: "attribute", value, alternatives });
  }
  // Birden cok renk secenektir ("siyah ya da lacivert"): biri yeter.
  const colors = intent.colors.flatMap((color) => surfacesOf(color, lexicon));
  if (colors.length > 0)
    out.push({ kind: "color", value: intent.colors.join(" / "), alternatives: colors });
  return out;
}

/** Kullanicinin soyledigi marka; modelin cikardigi ("iphone" -> Apple) kriter degildir. */
export function brandCriterion(intent: {
  brand: string | null;
  query: string;
  excludeBrands?: readonly string[];
}): ExplicitCriterion | null {
  const words = intent.brand ? wordsOf(intent.brand) : [];
  // "Nike olmayan": dislanan marka asla zorunlu kilinmaz.
  if (intent.excludeBrands?.some((name) => wordsOf(name).join(" ") === words.join(" ")))
    return null;
  const said = new Set(wordsOf(intent.query));
  if (words.length === 0 || !words.every((word) => said.has(word))) return null;
  return { kind: "brand", value: intent.brand as string, alternatives: [words] };
}

/** Sorgudaki cekimli kelime baslikta yalin gecebilir ("fani" ~ "Fan"). */
export function titleHasStem(word: string, title: string): boolean {
  return wordsOf(title).some(
    (candidate) =>
      candidate.length >= 3 &&
      word.startsWith(candidate) &&
      SUFFIXES.has(word.slice(candidate.length)),
  );
}

function hasWord(word: string, document: ReadonlySet<string>): boolean {
  if (document.has(word)) return true;
  if (/\d/.test(word) || word.length < 3) return false;
  for (const candidate of document) {
    if (candidate.startsWith(word) && SUFFIXES.has(candidate.slice(word.length))) return true;
  }
  return false;
}

/** Urun kriteri kanitliyor mu. */
export function satisfiesCriterion(
  criterion: ExplicitCriterion,
  evidence: CriteriaEvidence,
): boolean {
  const document = new Set(
    [evidence.title, evidence.brandName ?? "", ...evidence.facts].flatMap((text) => wordsOf(text)),
  );
  return criterion.alternatives.some((words) => words.every((word) => hasWord(word, document)));
}

export function satisfiesAll(
  criteria: readonly ExplicitCriterion[],
  evidence: CriteriaEvidence,
): boolean {
  return criteria.every((criterion) => satisfiesCriterion(criterion, evidence));
}

/**
 * Sorgudan nitelik kelimelerini ayirir: genis arama yalniz urun adiyla yapilir, nitelikler sonra
 * kanitlanir. Urun adi kalmiyorsa ya da ayrilacak bir sey yoksa `null`.
 */
export function coreQuery(query: string, criteria: readonly ExplicitCriterion[]): string | null {
  const removable = new Set(criteria.flatMap((c) => c.alternatives.flat()));
  const tokens = query.split(/\s+/).filter(Boolean);
  // Tek kelime sinirinda calisilir; "128 gb" gibi iki parcali degerler `wordsOf` ile birlesir.
  const kept: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const pair = wordsOf(`${tokens[i]} ${tokens[i + 1] ?? ""}`);
    if (pair.length === 1 && tokens[i + 1] !== undefined && removable.has(pair[0] as string)) {
      i += 1;
      continue;
    }
    const words = wordsOf(tokens[i] as string);
    if (words.length > 0 && words.every((word) => removable.has(word) || FILLER.has(word)))
      continue;
    kept.push(tokens[i] as string);
  }
  if (kept.length === tokens.length || !kept.some((token) => /\p{L}{3}/u.test(token))) return null;
  return kept.join(" ");
}

/**
 * Adaylarin baslik disi kanitlari (tek sorgu). Hata olursa bos doner: kanit azalir, urun gosterimi
 * daralir; dogrulanmamis urun asla gecmez.
 */
export async function loadCriteriaFacts(
  db: Database,
  productIds: readonly number[],
): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  if (productIds.length === 0) return out;
  try {
    const rows = await db.execute<{ id: string; color: string | null; facts: string[] | null }>(sql`
      SELECT p.id, p.color,
             (SELECT array_agg(concat_ws(' ', pa.source_value, pa.value_text,
                                         array_to_string(pa.value_tokens, ' ')))
                FROM product_attribute pa WHERE pa.product_id = p.id) AS facts
        FROM product p WHERE p.id = ANY(${sql.param([...productIds])}::bigint[])`);
    for (const row of rows.rows)
      out.set(Number(row.id), [...(row.color ? [row.color] : []), ...(row.facts ?? [])]);
  } catch (error) {
    console.error(
      "[sohbet] criteria facts failed",
      error instanceof Error ? error.name : "unknown",
    );
  }
  return out;
}
