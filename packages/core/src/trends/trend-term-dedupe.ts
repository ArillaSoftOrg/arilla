/**
 * Tema tekilleştirme sırası (karar 0317, 0152). Bir koleksiyon birden çok temadaysa şeritte yalnız ilk
 * sıradaki temada görünür: `dedupe_rank` (küçük = yüksek öncelik), eşitlikte `sort_order`, sonra `id`.
 * Hiçbir terim adı bilinmez; öncelik tamamen VERİDİR. `sort_order` (sayfa sırası) ayrı kalır.
 * F3'te okuma yolu bu sırayı kullanır; bugün yalnız saf işlev ve testidir.
 */
export interface DedupeTerm {
  id: number;
  dedupeRank: number;
  sortOrder: number;
}

export function compareForDedupe(a: DedupeTerm, b: DedupeTerm): number {
  return a.dedupeRank - b.dedupeRank || a.sortOrder - b.sortOrder || a.id - b.id;
}

/** Koleksiyonun şeridini seçer: üyesi olduğu temalar arasında en yüksek öncelikli olan. */
export function pickDedupeTheme<T extends DedupeTerm>(memberThemes: readonly T[]): T | null {
  return [...memberThemes].sort(compareForDedupe)[0] ?? null;
}
