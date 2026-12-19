/**
 * `/trendler` metinleri (arayuz Turkce, ALL CAPS yok; "satin al", "dupe",
 * "ucuz" gecmez - docs/glossary.md). Trend basliklari ve aciklamalari DB'dedir
 * (`trend` tablosu); burada yalnizca sayfa kromu.
 */
export const TREND_COPY = {
  pageTitle: "Trendler",
  metaTitle: "Trendler – ManiCepte",
  metaDescription:
    "Öne çıkan stiller ve ürün fikirleri. Her trendde ürünleri farklı mağazalardaki fiyatlarıyla karşılaştırabilirsin.",
  pageDescription: "Stil, yaşam ve alışveriş ilhamı.",
  navLabel: "Trend konuları",
  back: "Trendler",
  backAria: "Tüm trendlere dön",
  productsHeading: "Bu trendin ürünleri",
  /** Detay sayfasında ürün ızgarasının görünen başlığı. */
  productsSectionTitle: "Koleksiyondaki ürünler",
  loading: "Trendler yükleniyor",
  loadingDetail: "Trend ürünleri yükleniyor",
  emptyTitle: "Şu an gösterilecek trend yok",
  emptyDescription: "Trendler hazırlanırken ana sayfadan arama yapabilirsin.",
  emptyAction: "Ana sayfaya dön",
  /** "Öne Çıkanlar" sekmesi ve genel akis; kategori/tema etiketleri DB'dendir (karar 0317). */
  featured: "Öne Çıkanlar",
  all: "Tüm koleksiyonlar",
  /** Sekme satirindaki belirgin erisim baglantisi ve acilir bolumun eylemi. */
  allLink: "Tüm koleksiyonlar",
  allShow: "Tümünü göster",
  /** Öne çıkan kartın yönlendirme ipucu (bağlantı kartın tamamıdır; ayrı bağlantı değildir). */
  /** Biten sezonluk/kampanya bilgilendirmesi (karar 0319); sade, uyarı değil. */
  seasonEnded:
    "Bu koleksiyonun sezonu sona erdi. Fiyatlar ve stok durumu güncel olmayabilir; ürün sayfalarında güncel fiyatları görebilirsin.",
  campaignEnded:
    "Bu kampanya sona erdi. Fiyatlar ve stok durumu güncel olmayabilir; ürün sayfalarında güncel fiyatları görebilirsin.",
  /** Yaklaşan koleksiyonun doğrudan adresi (karar 0319); tarih `trendUpcomingNote` ile biçimlenir. */
  upcomingFallback: "Bu koleksiyon yakında yayına girecek.",
  exploreCollection: "Koleksiyonu keşfet",
  /** Detay sayfası sonu: başka güncel koleksiyonlar. */
  continueExploring: "Keşfetmeye devam et",
} as const;

/** "+8 ürün" (docs/copy.md: ürün sayısı). */
export function moreProductsLabel(extra: number): string {
  return `+${extra} ürün`;
}

/** "24 ürün". */
export function trendProductCountLabel(count: number): string {
  return `${count.toLocaleString("tr-TR")} ürün`;
}

/** "Bu koleksiyon 15 Nisan 2027 tarihinde yayına girecek." (gün: Europe/Istanbul, `YYYY-MM-DD`). */
export function trendUpcomingNote(day: string | null | undefined): string {
  if (!day) return TREND_COPY.upcomingFallback;
  const label = new Date(`${day}T12:00:00Z`).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return `Bu koleksiyon ${label} tarihinde yayına girecek.`;
}
