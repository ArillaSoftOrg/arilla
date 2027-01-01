/** docs/copy.md "Kütüphane". Ekranda görünen metinler; ALL CAPS ve yasaklı sözcük yok. */
export const LIBRARY_COPY = {
  trigger: "Kütüphane",
  title: "Kütüphane: araştırma geçmişin",
  categoriesLabel: "Kategoriler",
  categories: {
    all: "Tümü",
    moda: "Moda",
    elektronik: "Elektronik",
    mobilya: "Mobilya",
    parfum: "Parfüm",
    "ev-yasam": "Ev ve Yaşam",
    diger: "Diğer",
  },
  searchOpen: "Araştırmalarda ara",
  searchLabel: "Araştırmalarda ara",
  searchPlaceholder: "Araştırmalarda ara",
  loading: "Yükleniyor",
  empty: "Araştırmaların burada listelenir.",
  emptyFiltered: "Bu süzgeçle eşleşen araştırma yok.",
  error: "Kütüphane şu an yüklenemedi.",
  retry: "Tekrar dene",
  prevPage: "Önceki sayfa",
  nextPage: "Sonraki sayfa",
  pageLabel: "Sayfa",
} as const;

/** Sohbet silme onayı (karar 0367); Kütüphane satırı ve açık sohbet çubuğu aynı metni kullanır. */
export const CHAT_DELETE_COPY = {
  open: "Sohbeti sil",
  title: "Sohbet silinsin mi?",
  description:
    "Mesajlar, eklediğin fotoğraflar ve varsa paylaşım bağlantısı silinir. Bu işlem geri alınamaz.",
  confirm: "Sohbeti sil",
  pending: "Siliniyor",
  cancel: "Vazgeç",
  close: "Kapat",
  failed: "Sohbet silinemedi. Bağlantını kontrol edip tekrar dene.",
  signedOut: "Oturumun sona ermiş. Giriş yapıp tekrar dene.",
  missing: "Bu sohbet bulunamadı. Daha önce silinmiş olabilir.",
} as const;
