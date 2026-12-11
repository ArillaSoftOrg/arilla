/** docs/copy.md `share.conversation_*` (karar 0256). Arayuz metni Turkce, ALL CAPS yok. */
export const CHAT_SHARE_COPY = {
  action: "Paylaş",
  actionLabel: "Sohbeti paylaş",
  working: "Bağlantı hazırlanıyor",
  copied: "Bağlantı kopyalandı.",
  shared: "Bağlantı paylaşıldı.",
  notice: "Bağlantıyı bilen herkes bu sohbeti görebilir. Görsellerin paylaşılmaz.",
  extend: "Yeni mesajları da ekle",
  extended: "Yeni mesajlar bağlantıya eklendi.",
  revoke: "Paylaşımı kapat",
  revoked: "Paylaşım kapatıldı. Bağlantı artık açılmıyor.",
  close: "Kapat",
  failed: "Bağlantı kopyalanamadı. Adresi seçip kopyalayabilirsin.",
  fieldLabel: "Sohbet bağlantısı",
  unavailable: "Şu an paylaşılamıyor. Biraz sonra yeniden dene.",
  rateLimited: "Bugün çok fazla bağlantı oluşturdun. Yarın yeniden dene.",
  noMessages: "Paylaşmak için önce bir mesaj gönder.",
  pageTitle: "Paylaşılan sohbet",
  pageIntro: "Bu sohbet bir kullanıcı tarafından paylaşıldı. Görseller ve oylar gösterilmez.",
  pageOpenHome: "Kendi aramanı başlat",
  resultsMore: "Önceki aramalar yalnızca anlaşılan ölçütlerle gösterilir.",
  noResults: "Bu ölçütlerle şu an ürün bulunamadı.",
  resultsUnavailable: "Sonuçlar şu an yüklenemedi.",
  threadLabel: "Paylaşılan sohbet",
  userSaid: "Kullanıcı",
  assistant: "Asistan",
} as const;

/** Karar 0284: paylaşım kapsamı cümleleri (sayı içerdiği için sabit metin tablosunun dışında). */
export function shareScopeText(shared: number): string {
  return `Paylaşılan kapsam: bu sohbetteki ${shared} mesaj ve ürün sonuçları, yalnızca okunabilir.`;
}

export function shareScopeNewerText(count: number): string {
  return `Bağlantı oluşturulduktan sonra ${count} yeni mesaj eklendi; bunlar paylaşılmıyor.`;
}
