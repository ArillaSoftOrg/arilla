# 0392 — Yükleniyor, boş ve hata durumları (Design System 2.0, PR 5)

## Karar

- **Boş durum** ortak `EmptyState`'tir: yumuşak lime zeminli sade ikon (`--selected-bg`/`--selected-ink`,
  yalnız dekoratif), kısa başlık, açıklama ve bağlama uygun **en çok bir** eylem. Gri kutu yoktur.
  Eylem siyah/beyazdır (#751). Sayfada zaten asıl eylem varsa (bağlantı araması formu, yakın sonuç
  listesi) ikinci düğme eklenmez.
- **Hata**: kök ve global hata ekranı marka adını ve sabit ana gezinmeyi (Trendler, Keşfet,
  Fiyatı Düşenler) korur; veri okumaz. Her hata ekranında "Tekrar dene" vardır. Teknik ayrıntı
  gösterilmez (karar 0104).
- **Yükleniyor**: kütüphane sayfaları ve ürün sayfası iskeleti sayfa içi `<Suspense>` ile, gerçek
  sayfanın kutu sınıflarıyla çizer. Yapay bekleme ve yeni animasyon yoktur. Oturum, 404 ve 308
  kararı sınırın **üstünde** kalır.

## Gerekçe

Rota düzeyinde `loading.tsx` yanıtı hemen akıtır; `notFound()` 200 + `noindex`, `redirect()` istemci
gezinmesi olur (karar 0083). Sayfa içi sınır durum kodlarını korur.

## Bilinen sonuç

Ürün sayfasında fiyat, mağaza listesi ve yapılandırılmış veri HTML akışının ikinci parçasında gelir.
JavaScript çalıştırmayan bir istemci iskeleti görür; içerik yine aynı yanıttadır.

## Reddedilen

- `/urun` ve kütüphane rotalarına `loading.tsx`: 404/yönlendirme durum kodlarını bozar.
- Her boş ekrana aynı "Keşfet'e göz at" düğmesi: bağlamı kaybettirir.
