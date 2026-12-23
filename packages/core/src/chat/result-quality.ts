/**
 * Karar 0299: sohbet sonuc kalitesi (saf fonksiyonlar). Yeni arama motoru ya da sozluk yoktur;
 * mevcut aramanin girdisini (niyet metni) ve ciktisini (kartlar) sadelestirir.
 *
 * - `splitPurposeWords`: kullanim amaci / tercih kelimeleri (niyetin `use_case`, `style`, `recipient`,
 *   `occasion` ozellikleri) ZORUNLU baslik kelimesi olmaz; siralamada yumusak terim olur. Kullanicinin
 *   urun adi, marka, fiyat, renk, beden ve dislamalari buraya girmez (onlar ayri alanlardadir).
 * - `dedupeListings`: ayni urunun cok satici ilani tek kart olur.
 */
import { foldForMatch } from "../search/text-match.ts";

const PURPOSE_KEYS: ReadonlySet<string> = new Set(["use_case", "style", "recipient", "occasion"]);
/** Secenek etiketinden sorguya sizan dolgu ("seyahat TIPI"); yalniz amac kelimesinin hemen yaninda. */
const FILLER = new Set(["tipi", "turu", "cesidi", "modeli"]);

const words = (text: string): string[] =>
  foldForMatch(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

export function splitPurposeWords(
  query: string,
  attributes: Readonly<Record<string, string>>,
): { query: string; soft: string[] } {
  const purpose = new Set<string>();
  for (const [key, value] of Object.entries(attributes)) {
    if (PURPOSE_KEYS.has(key)) for (const word of words(value)) purpose.add(word);
  }
  if (purpose.size === 0) return { query, soft: [] };
  const tokens = query.split(/\s+/).filter(Boolean);
  const kept: string[] = [];
  const soft: string[] = [];
  let previousWasPurpose = false;
  for (const token of tokens) {
    const folded = foldForMatch(token).replace(/[^a-z0-9]+/g, "");
    const isPurpose = folded !== "" && purpose.has(folded);
    const isFiller: boolean = FILLER.has(folded) && (previousWasPurpose || kept.length === 0);
    if (isPurpose) soft.push(folded);
    previousWasPurpose = isPurpose;
    if (isPurpose || isFiller) continue;
    kept.push(token);
  }
  // En az iki kelime kalmiyorsa sorgu aynen korunur: urun turunu asla yumusatma.
  if (kept.length < 2) return { query, soft: [] };
  return { query: kept.join(" "), soft };
}

interface Listing {
  title: string;
  primaryImageUrl: string | null;
  minPrice: number | null;
}

const listingKey = (title: string): string =>
  foldForMatch(title)
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 64);

export function dedupeListings<T extends Listing>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const byTitle = `t:${listingKey(item.title)}`;
    const byImage = item.primaryImageUrl
      ? `i:${item.primaryImageUrl}|${item.minPrice ?? ""}`
      : null;
    if (seen.has(byTitle) || (byImage !== null && seen.has(byImage))) continue;
    seen.add(byTitle);
    if (byImage !== null) seen.add(byImage);
    out.push(item);
  }
  return out;
}

/** Yumusak terimi basliginda gecen urunler once (kararli; digerleri elenmez). */
export function promoteSoft<T extends { title: string }>(
  items: readonly T[],
  soft: readonly string[],
): T[] {
  if (soft.length === 0) return [...items];
  const hit = (item: T) => {
    const title = foldForMatch(item.title);
    return soft.some((word) => title.includes(word));
  };
  return [...items.filter(hit), ...items.filter((item) => !hit(item))];
}
