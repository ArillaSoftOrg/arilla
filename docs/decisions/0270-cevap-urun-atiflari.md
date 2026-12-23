# 0270 — Sonuç cevabının ürün atıfları ve kartları

Bayrak: `CHAT_ANSWER_PRODUCT_REFS` (yalnız `on`; varsayılan kapalı).

## Karar
- Bayrak ve `CHAT_TURN_V3` açıkken cevabın ürün gerçekleri, sorunun sorulduğu sonuç bloğunun
  snapshot'ından okunur: son `search` mesajının turu + mesaj anındaki sekme (`<sekme>:1`).
  Niyet o bloktan beri değiştiyse ya da snapshot yoksa bugünkü canlı arama kullanılır ve
  **atıf üretilmez**.
- `p1..p8` → `productId` eşlemesi sunucuda, model girdisiyle birlikte kurulur. Yalnız doğrulanan
  paragrafların kanıt gösterdiği atıflar `payload.answer.source` + `refs` olarak saklanır
  (jsonb; migration yok). Model ürün kimliği veremez.
- Kartlar snapshot satırından çizilir (fiyat modelin gördüğü fiyattır). Okuma tek sorgudur;
  sahiplik, konuşma ve "tur cevaptan önce" koşulları sorgunun içindedir.
- Etiket "Cevabın dayandığı ürünler". Öneri/gerekçe metni eklenmez.
- Eski cevaplar ve paylaşım görünümü değişmez.

## Gerekçe
Cevap düz metindi ve gerçekler ayrı bir aramadan geliyordu; ekrandaki ürün ve fiyatla aynı olduğu
garanti değildi.

## Reddedilen
- Metin içinde ürün adı eşleştirip bağlantı vermek: model adı yeniden yazabilir.
- `productId` listesinden canlı kart çizmek: fiyat cevaptaki fiyattan ayrışır.
