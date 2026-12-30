/**
 * Beden sırası: basit beden listesi ve fiyatı bedene göre değişen ürünün seçicisi aynı
 * sırayı kullanır. Sayılar küçükten büyüğe, harf bedenleri XS..XXL, kalanlar alfabetik.
 */
const LETTER_SIZE_RANK: Record<string, number> = { xs: 0, s: 1, m: 2, l: 3, xl: 4, xxl: 5 };

export function compareSizeNorm(a: string, b: string): number {
  const numberA = Number(a);
  const numberB = Number(b);
  if (Number.isFinite(numberA) && Number.isFinite(numberB)) return numberA - numberB;
  const rankA = LETTER_SIZE_RANK[a.toLocaleLowerCase("en-US")] ?? Number.POSITIVE_INFINITY;
  const rankB = LETTER_SIZE_RANK[b.toLocaleLowerCase("en-US")] ?? Number.POSITIVE_INFINITY;
  if (rankA !== rankB) return rankA - rankB;
  return a.localeCompare(b, "tr");
}
