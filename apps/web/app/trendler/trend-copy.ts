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
  /** Sekme ve kesit adlari (karar 0316): "Öne Çıkanlar" + 9 konu; temalar; genel akis. */
  featured: "Öne Çıkanlar",
  topics: {
    "moda-aksesuar": "Moda & Aksesuar",
    teknoloji: "Teknoloji",
    "ev-yasam": "Ev & Yaşam",
    "guzellik-bakim": "Güzellik & Bakım",
    "spor-outdoor": "Spor & Outdoor",
    "hobi-eglence": "Hobi & Eğlence",
    "anne-bebek-cocuk": "Anne, Bebek & Çocuk",
    "otomobil-aksesuar": "Otomobil & Aksesuar",
    "evcil-hayvan": "Evcil Hayvan",
  },
  themes: {
    sezonluk: "Sezonluk",
    ogrenci: "Öğrenci",
  },
  themeDescriptions: {
    sezonluk: "Mevsime ve döneme göre seçilmiş koleksiyonlar.",
    ogrenci: "Kampüse, yurda ve yeni döneme hazırlık.",
  },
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
