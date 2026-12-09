# 0262 — Uyarlanabilir ürün kartı bilgi katmanı, en kısa sütun masonry, tek satırlı şerit

**Karar.** (1) "Alışverişe devam et" masonry yerine tek satırlı yatay şerittir (`ProductCarousel`): eşit
boyutlu kare görselli kartlar, scroll-snap, dokunmatik kaydırma, imleçli cihazda önceki/sonraki düğmeleri,
kronolojik sıra. (2) Masonry "en kısa sütun önce" ile yerleşir (`masonry-placement.ts`); görseli çerçevelenmiş
kartlar sütununa kilitlenir, sonradan eklenenler mevcutları kaydırmaz; sıra DOM/öneri sırasıdır.
(3) Bilgi katmanı artık görselin üstünde blur/gradyanla değil: analiz ürünün altındaki gerçek boş alanı ölçer
ve `overlay` (boş alan yeter, metin arka plan parlaklığına göre renklenir), `hybrid` (kısmi örtüşme, düz zemin,
ürüne değmez) ya da `separated` (varsayılan, görselin altında) seçer. Analiz yoksa/`contain`/CORS yok: `separated`.
(4) Görsel işleme `use-smart-media.ts` içinde ortaktır (Keşfet, sohbet, şerit).

**Gerekçe.** Mobilde sabit katman ürünü örtüyordu; blur/gradyan beyaz zeminde kirli gri veriyordu ve mobilde
pahalıdır. Sunucu, model, şema, ücretli API yok (kural 1, 5); önbellek `arilla.smartimg.v2` (parlaklık eklendi).

**Reddedilen.** Sabit overlay yüksekliği; sunucuda görsel analizi; sütun yerleşimi için JS masonry kütüphanesi.

**Sınırlılık.** Analiz yalnız CORS izinli CDN'lerde çalışır; diğerlerinde kart `separated` kalır. Gerçek katalog
ve 320–1920 px tarayıcı doğrulaması ayrıca yapılmalıdır.
