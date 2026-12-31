# 0393 — Yükleniyor, boş ve hata durumları (Design System 2.0, PR 5)

## Karar

- **Boş durum** ortak `EmptyState`'tir: yumuşak lime zeminli sade ikon (`--selected-bg`/`--selected-ink`,
  yalnız dekoratif), kısa başlık, açıklama ve bağlama uygun **en çok bir** eylem. Gri kutu yoktur.
  Eylem siyah/beyazdır (#751). Sayfada zaten asıl eylem varsa (bağlantı araması formu, yakın sonuç
  listesi) ikinci düğme eklenmez.
- **Hata**: kök ve global hata ekranı marka adını ve sabit ana gezinmeyi (Trendler, Keşfet,
  Fiyatı Düşenler) korur; veri okumaz. Her hata ekranında "Tekrar dene" vardır. Teknik ayrıntı
  gösterilmez (karar 0104).
- **Yükleniyor**: kütüphane sayfaları (noindex, oturumlu) iskeleti sayfa içi `<Suspense>` ile, gerçek
  sayfanın kutu sınıflarıyla çizer. Yapay bekleme ve yeni animasyon yoktur. Oturum yönlendirmesi
  sınırın **üstünde** kalır. Yükleme sürerken altbilgi boyanmaz; yüklenmiş sayfaya `min-height`
  eklenmez.
- **Ürün sayfasında iskelet yoktur.** Ad, fiyat, mağazalar, yapılandırılmış veri ve metadata
  JavaScript çalıştırılmadan, sunucu render'ında okunur.

## Gerekçe

Rota düzeyinde `loading.tsx` yanıtı hemen akıtır; `notFound()` 200 + `noindex`, `redirect()` istemci
gezinmesi olur (karar 0083). Sayfa içi sınır durum kodlarını korur, ama akan içerik HTML'de gizli
parça olarak gelir ve JavaScript olmadan görünmez. Ürün sayfası SEO rotası olduğundan bu kabul edilmez.

## Reddedilen

- `/urun` sayfasında `loading.tsx` ya da sayfa içi `<Suspense>` iskeleti: yukarıdaki iki nedenle.
- Her boş ekrana aynı "Keşfet'e göz at" düğmesi: bağlamı kaybettirir.
