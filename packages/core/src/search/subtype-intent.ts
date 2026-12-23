/**
 * Karar 0305: baskin niyet. Sohbet modeli, kullanicinin buyuk olasilikla KASTETMEDIGI alt tur
 * sozcuklerini verir (kategori basina liste yok). Burada dogrulanir: kullanicinin istedigi hicbir sey
 * geri itilmez. Terimler urun ELEMEZ, yalniz siralamada alta alir.
 */
import { foldForMatch } from "./text-match.ts";

const MAX_TERMS = 6;

/** `stated`: kullanicinin istegini tasiyan metinler (sorgu, marka, nitelikler). */
export function validSecondaryTerms(
  terms: readonly string[] | undefined,
  stated: readonly (string | null | undefined)[],
): string[] {
  if (!terms?.length) return [];
  const asked = foldForMatch(stated.filter(Boolean).join(" "))
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3);
  const out: string[] = [];
  for (const term of terms) {
    const folded = foldForMatch(term)
      .replace(/[^a-z0-9 ]+/g, " ")
      .trim()
      .replace(/\s+/g, " ");
    if (folded.length < 3 || folded.length > 24 || out.includes(folded)) continue;
    // Ortak govde ("tuslu" ~ "tus"): kullanici bu alt turden soz etmisse terim gecersiz.
    const mentioned = folded
      .split(" ")
      .some((part) => asked.some((word) => word.startsWith(part) || part.startsWith(word)));
    if (!mentioned) out.push(folded);
    if (out.length >= MAX_TERMS) break;
  }
  return out;
}

/** Kelime basi eslesen desen (katlanmis baslik icin); terim yoksa null. Terimler [a-z0-9 ] temizdir. */
export function secondaryPattern(terms: readonly string[] | undefined): string | null {
  return terms?.length ? `\\m(?:${terms.join("|")})` : null;
}

/** Sira korunur; alt tur terimi tasiyan basliklar sona iner (anlamsal birlestirme sonrasi). */
export function demoteSecondary<T extends { title: string }>(
  items: readonly T[],
  terms: readonly string[] | undefined,
): readonly T[] {
  if (!terms?.length) return items;
  const test = new RegExp(`(?<![a-z0-9])(?:${terms.join("|")})`);
  const hit = items.filter((item) => test.test(foldForMatch(item.title)));
  if (hit.length === 0 || hit.length === items.length) return items;
  return [...items.filter((item) => !hit.includes(item)), ...hit];
}
