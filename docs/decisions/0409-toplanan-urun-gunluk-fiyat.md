# 0409 — Toplanan ürünün fiyatı günde bir okunur

**Karar (1 Ocak 2027, kullanıcı onayı).** Sunucu mağaza toplayıcısı (0389) bir kez fiyatını okuduğu ürünü
14 gün yerine 1 gün sonra yeniden okur. Her turun en az beşte biri hiç okunmamış adreslere ayrılır.
İstek aralığı, günlük tavan (`collection_source.daily_max_requests`) ve engelde durma değişmez.

**Gerekçe.** Fiyat geçmişi ancak düzenli gözlemle oluşur.

**Sınırlar.**
- Yalnız sunucunun okuyabildiği mağazalar: gratis, koton, beymen, dermoeczanem, damattween, king, fakir.
  Hepsiburada, Trendyol, n11, PttAVM ve Pazarama sunucuyu reddeder (403 / robots).
- Bilinen ürün sayısı günlük tavanın beşte dördünü aşınca yenileme aralığı kendiliğinden uzar.

**Reddedilen.** Tavanı kendiliğinden yükseltmek; önce hep yenilemek (keşif dururdu).
