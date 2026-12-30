/** Metinler docs/copy.md `error.*`. Hem `app/not-found.tsx` hem bağımsız 404 belgesi bunu kullanır. */
export const NOT_FOUND_COPY = {
  eyebrow: "Sayfa bulunamadı",
  title: "Burada aradığın sayfayı bulamadık.", // error.not_found
  body: "Bağlantı değişmiş, taşınmış ya da henüz yayına alınmamış olabilir. ManiCepte'de aramaya devam etmek için aşağıdaki yollardan birini deneyebilirsin.", // error.not_found_body
  homeAction: "Aramaya dön", // error.home_action
  backAction: "Önceki sayfaya dön",
  hint: "İstersen ürünü yeniden arayabilir veya öne çıkanlara bakabilirsin.",
} as const;
