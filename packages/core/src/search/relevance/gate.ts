/**
 * Sunum kapisi (karar 0370): `search()` disindan gelen urun listeleri (anlamsal ekler, tam urun aramasi)
 * ayni hukumden gecer. `shadow`: liste degismez, yalniz sayilar loglanir.
 */
import {
  type Candidate,
  judge,
  type RelevanceMode,
  type RelevanceReason,
  type Requirement,
} from "./relevance.ts";

export interface GateItem {
  title: string;
  brandName: string | null;
  categoryPath: string | null;
  minPrice: number | null;
}

export const candidateOf = (item: GateItem): Candidate => ({
  title: item.title,
  brandName: item.brandName,
  categoryPath: item.categoryPath,
  price: item.minPrice,
});

/** Yalniz sabit neden kodlari ve sayilar: sorgu, baslik ya da kimlik YAZILMAZ. */
export function logRelevance(
  mode: RelevanceMode,
  scanned: number,
  removed: ReadonlyMap<RelevanceReason, number>,
): void {
  if (removed.size === 0) return;
  console.info(
    JSON.stringify({
      event: "search_relevance",
      mode,
      scanned,
      removed: Object.fromEntries(removed),
    }),
  );
}

export function gateItems<T extends GateItem>(
  mode: RelevanceMode,
  requirement: Requirement,
  items: readonly T[],
): T[] {
  if (mode === "off") return [...items];
  const removed = new Map<RelevanceReason, number>();
  const kept = items.filter((item) => {
    const { verdict, reason } = judge(requirement, candidateOf(item));
    if (verdict !== "wrong" || reason === null) return true;
    removed.set(reason, (removed.get(reason) ?? 0) + 1);
    return false;
  });
  logRelevance(mode, items.length, removed);
  return mode === "on" ? kept : [...items];
}
