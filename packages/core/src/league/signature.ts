/**
 * "Ayni amac" tekillestirmesi: yapilandirilmis arama niyetinden imza (ek model cagrisi YOK).
 * Siralama imzaya girmez. Turkce harf, bosluk, noktalama ve kelime sirasi onemsizdir; butce
 * yalniz anlamli farkta (yaklasik yuzde 25 basamak) yeni amac sayilir.
 */
import { createHash } from "node:crypto";
import { foldTurkish } from "../search/normalize.ts";

export interface SignatureIntent {
  query?: string | null;
  category?: string | null;
  brand?: string | null;
  colors?: readonly string[] | null;
  size?: string | null;
  priceMin?: number | null;
  priceMax?: number | null;
  attributes?: Record<string, string> | null;
}

const clean = (value: string): string =>
  foldTurkish(value)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const band = (price: number | null | undefined): string =>
  typeof price === "number" && price > 0
    ? String(Math.round(Math.log(price) / Math.log(1.25)))
    : "";

export interface ResearchSignature {
  /** Sorgu disi kosullar. */
  facets: string;
  /** Sirali, tekil sorgu sozcukleri. */
  words: string;
}

export function researchSignature(intent: SignatureIntent): ResearchSignature {
  const facets = [
    clean(intent.category ?? ""),
    clean(intent.brand ?? ""),
    [...(intent.colors ?? [])].map(clean).sort().join(","),
    clean(intent.size ?? ""),
    band(intent.priceMin),
    band(intent.priceMax),
    Object.entries(intent.attributes ?? {})
      .map(([key, value]) => `${clean(key)}=${clean(value)}`)
      .sort()
      .join(","),
  ].join("|");
  const words = [...new Set(clean(intent.query ?? "").split(" "))].filter(Boolean).sort().join(" ");
  return { facets, words };
}

export function signatureKey(signature: ResearchSignature): string {
  return `${signature.words.slice(0, 300)}#${createHash("sha256")
    .update(`${signature.facets}#${signature.words}`)
    .digest("hex")
    .slice(0, 24)}`;
}

function distanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const skipA = a.length >= b.length ? 1 : 0;
  const skipB = b.length >= a.length ? 1 : 0;
  return a.slice(i + skipA) === b.slice(i + skipB);
}

/**
 * Saklanan anahtar ile yeni imza ayni amac mi? Ozet esitse evet; yoksa kosullar ayni ve sorgular
 * yalniz tek harflik yazim farki tasiyorsa (rakamli sozcukler birebir: "iphone 15" != "iphone 16").
 */
export function isSameResearch(storedKey: string, next: ResearchSignature): boolean {
  if (storedKey === signatureKey(next)) return true;
  const hash = storedKey.slice(storedKey.lastIndexOf("#") + 1);
  const words = storedKey.slice(0, storedKey.lastIndexOf("#"));
  const sameFacets =
    hash === createHash("sha256").update(`${next.facets}#${words}`).digest("hex").slice(0, 24);
  if (!sameFacets) return false;
  const digits = (text: string) =>
    text
      .split(" ")
      .filter((w) => /\d/.test(w))
      .join(" ");
  if (digits(words) !== digits(next.words)) return false;
  return words.length >= 6 && distanceAtMostOne(words, next.words);
}
