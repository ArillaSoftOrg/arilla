import type { TrendSummary } from "./types.ts";

/** Sayfa sonu "Keşfetmeye devam et" bölümündeki en çok koleksiyon sayısı. */
export const RELATED_TREND_LIMIT = 4;

/**
 * Bir koleksiyonun detay sayfası için en çok `limit` başka koleksiyon (yeni öneri algoritması DEĞİL:
 * mevcut sınıflandırma ve `sort_order` sırası). `candidates` zaten yayın takvimi politikasından
 * geçmiş genel listedir (`getPublicTrends`); burada ayrıca süzülmez. Sıra: önce aynı ana kategori,
 * sonra ortak tema, sonra kalanlar; her grup kendi içinde girdi sırasında. Mevcut koleksiyon ve
 * tekrar eden kayıt çıkmaz.
 */
export function pickRelatedTrends(
  current: Pick<TrendSummary, "id" | "category"> & {
    classification?: TrendSummary["classification"];
  },
  candidates: readonly TrendSummary[],
  limit: number = RELATED_TREND_LIMIT,
): TrendSummary[] {
  const primary = current.classification?.primary ?? null;
  const themes = new Set(current.classification?.themes ?? []);
  const rank = (item: TrendSummary): number => {
    const own = item.classification;
    if (primary && own?.primary === primary) return 0;
    if (own?.themes.some((slug) => themes.has(slug))) return 1;
    if (!primary && !own && item.category === current.category) return 0;
    return 2;
  };
  const seen = new Set<number>([current.id]);
  const unique = candidates.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
  return unique
    .map((item, index) => ({ item, index, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, Math.max(0, limit))
    .map((entry) => entry.item);
}
