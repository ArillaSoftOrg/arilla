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
  loading: "Trendler yükleniyor",
  loadingDetail: "Trend ürünleri yükleniyor",
  emptyTitle: "Şu an gösterilecek trend yok",
  emptyDescription: "Trendler hazırlanırken ana sayfadan arama yapabilirsin.",
  emptyAction: "Ana sayfaya dön",
  /** "Öne Çıkanlar" sekmesi ve genel akis; kategori/tema etiketleri DB'dendir (karar 0317). */
  featured: "Öne Çıkanlar",
  /** Tema aciklamalari slug'a gore ARAYUZ metnidir (etiketler DB'den gelir); tanimsiz tema aciklamasiz. */
  themeDescriptions: {
    sezonluk: "Mevsime ve döneme göre seçilmiş koleksiyonlar.",
    ogrenci: "Kampüse, yurda ve yeni döneme hazırlık.",
  } as Readonly<Record<string, string>>,
  all: "Tüm koleksiyonlar",
  /** Sekme satirindaki belirgin erisim baglantisi ve acilir bolumun eylemi. */
  allLink: "Tüm koleksiyonlar",
  allShow: "Tümünü göster",
  /** Öne çıkan kartın yönlendirme ipucu (bağlantı kartın tamamıdır; ayrı bağlantı değildir). */
  exploreCollection: "Koleksiyonu keşfet",
} as const;

/** "+8 ürün" (docs/copy.md: ürün sayısı). */
export function moreProductsLabel(extra: number): string {
  return `+${extra} ürün`;
}

/** "24 ürün". */
export function trendProductCountLabel(count: number): string {
  return `${count.toLocaleString("tr-TR")} ürün`;
}
