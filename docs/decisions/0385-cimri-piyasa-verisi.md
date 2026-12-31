# 0385 — Cimri piyasa verisi

**Durum:** pilot (yalnız yerel).

**Karar:** Fiyat geçmişi eksikliği Cimri verisiyle giderilir. Kullanıcı, Cimri ile ürün, fiyat ve fiyat
geçmişi için yazılı izin anlaşması olduğunu bildirdi (31 Aralık 2026). CLAUDE.md'deki "scraping birincil
kaynak olmaz" kuralına yalnız bu izinli kaynak için istisna eklendi.

- Toplama yöneticinin kendi tarayıcısında, elle başlatılarak, 2 saniyede en çok bir istekle yapılır
  (`apps/cimri-collector-extension`). Erişim reddi ya da doğrulama ekranı toplamayı durdurur; aşılmaz.
- Sunucudan toplama yok: Cloudflare doğrulaması isteği reddediyor. Cimri feed/API ya da IP izni verirse ele alınır.
- Ürün sayfasının yapısal verisi ile fiyat geçmişi sorgusu (`/api/cimri`, `robots.txt` bu yolu yasaklıyor;
  dayanak yazılı izindir) okunur.
- Geçmiş, mağazalar arası günlük en düşük fiyattır: `market_price_day`. Mağaza geçmişi sayılmaz,
  `price_point` içine yazılmaz. Gözlem günü ile aktarım zamanı ayrıdır; yazılmış gün değiştirilmez.

**Reddedilen:** geçmişi `price_point`'e yazmak; grafikten değer tahmini; doğrulamayı aşacak sunucu tarayıcısı.

**Açık:** katalog eşleştirme, sıçrama eleme, Fiyatı Düşenler bağlantısı, üretim aktarımı.
