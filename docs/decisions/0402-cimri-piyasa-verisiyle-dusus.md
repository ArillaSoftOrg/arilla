# 0402 — Cimri piyasa verisiyle tek seferlik düşüş listesi

**Karar:** Kullanıcı, Cimri ile ürün, fiyat ve fiyat geçmişi için yazılı izin anlaşması olduğunu bildirdi
ve 8 ürünün "Fiyatı Düşenler" sayfasında gösterilmesini onayladı (1 Ocak 2027).

- `price_drop.method = 'market'`: referans, mağazalar arası günlük en düşük fiyatın (Cimri) düşüş öncesi
  30 günlük medyanıdır. Mağaza geçmişi değildir; `price_point`'e geçmiş yazılmaz, yalnız mağaza sayfasında
  doğrulanan güncel fiyat eklenir.
- Kart "Cimri piyasa verisi · <gün> fiyatı" notunu taşır. Satır, doğrulamadan 7 gün sonra görünmez;
  günlük iş bu satırları silmez.
- Yanlış varyant, yanlış ürün, şüpheli orijinallik ya da takip bağlantılı teklifler eklenmez.
- Toplama ve izin dayanağı karar 0385'tedir. Erişim reddi ya da bot doğrulaması aşılmaz; Cimri 31 Aralık'ta istekleri reddettiği için güncelleme yoktur.

**Reddedilen:** 24 saatlik tazelik kuralını genel olarak gevşetmek; piyasa verisini kendi gözlemimiz gibi sunmak.
- Ürün sayfası: piyasa geçmişi olan üründe grafik ve tablo `market_price_day` serisini “Piyasa fiyat geçmişi” başlığı
  ve kaynak notuyla gösterir (en çok 1 yıl). Fiyat özeti ve “en düşük” iddiaları kendi gözlemlerimizde kalır.
