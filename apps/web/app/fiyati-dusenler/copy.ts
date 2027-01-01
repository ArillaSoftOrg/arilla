/** docs/copy.md `price_drops.*`. */
export const PRICE_DROP_COPY = {
  title: "Fiyatı Düşenler",
  description: "Gözlenen fiyat düşüşleri, fiyat geçmişiyle birlikte.",
  lead: "Mağazanın bildirdiği indirimi değil, fiyat geçmişine dayanan düşüşü listeliyoruz. “Cimri” notlu ürünlerde karşılaştırma, mağazalar arasındaki en düşük fiyatın geçmişine göredir.",
  today: "Günün en büyük fiyat düşüşleri",
  count: (count: number) => `${count.toLocaleString("tr-TR")} fırsat`,
  stats: (average: number, max: number) =>
    `Ortalama %${average} düşüş · %${max}${dativeSuffix(max)} varan düşüş`,
  viewAll: (count: number) => `${count.toLocaleString("tr-TR")} fırsatı görüntüle`,
  savings: (amount: string) => `${amount} tasarruf`,
  previousNote: "Önceki gözleme göre",
  marketNote: (verifiedAt: string) =>
    `Cimri piyasa verisi · ${new Intl.DateTimeFormat("tr-TR", {
      day: "numeric",
      month: "long",
      timeZone: "Europe/Istanbul",
    }).format(new Date(verifiedAt))} fiyatı`,
  foreignNote: "TL tutarları yaklaşıktır; kargo ve vergiler dahil değildir.",
  previous: "Geri kaydır",
  next: "İleri kaydır",
  emptyTitle: "Şu an doğrulanmış bir fiyat düşüşü yok.",
  emptyBody: "Fiyatlar yeni gözlemlerle karşılaştırıldıkça düşüşler burada listelenir.",
  emptyAction: "Ürün ara",
  noMatchTitle: "Bu seçimle eşleşen ürün yok.",
  clear: "Süzgeçleri temizle",
  back: "Tüm kategoriler",
  filtersLabel: "Süzgeçler ve sıralama",
  brand: "Marka",
  merchant: "Mağaza",
  minPrice: (unit: string) => `En düşük fiyat (${unit})`,
  maxPrice: (unit: string) => `En yüksek fiyat (${unit})`,
  minDrop: "Düşüş oranı",
  atLeast: (percent: number) => `En az %${percent}`,
  sort: "Sırala",
  sortOptions: {
    dusus: "Düşüş oranı",
    tasarruf: "Tasarruf tutarı",
    yeni: "En yeni düşüş",
    "fiyat-artan": "Fiyat: artan",
    "fiyat-azalan": "Fiyat: azalan",
  },
  all: "Tümü",
  apply: "Uygula",
  page: (page: number, total: number) => `Sayfa ${page} / ${total}`,
  previousPage: "Önceki sayfa",
  nextPage: "Sonraki sayfa",
} as const;

/** Dative suffix of a percentage (0-99), following how the number is read aloud. */
export function dativeSuffix(value: number): string {
  const unit = value % 10;
  if (unit !== 0)
    return ["", "'e", "'ye", "'e", "'e", "'e", "'ya", "'ye", "'e", "'a"][unit] ?? "'e";
  return (
    ["'a", "'a", "'ye", "'a", "'a", "'ye", "'a", "'e", "'e", "'a"][Math.floor(value / 10) % 10] ??
    "'a"
  );
}
