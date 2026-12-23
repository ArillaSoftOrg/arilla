# 0262 — İhtiyaç odaklı netleştirme: alıcı ve vesile soruları

**Tarih:** 9 Aralık 2026
**Durum:** Kabul edildi.
**İlişkili:** 0074 (konuşmalı keşif), 0245 (model önerili netleştirme sorusu), 0030 (misafir motoru).

## Bağlam

0245 sonrası model yalnızca kullanım amacı, stil ve alt tür sorusu önerebiliyordu. "Hediye arıyorum",
"ne alayım" gibi ürün türü içermeyen ihtiyaç ifadelerinde asistan ne tür bir ürün istendiğini tahmin
ediyor ya da ürün türü sorusuna düşüyordu; kimin için, hangi vesile için alındığı hiç sorulmuyordu.
Bu bilgi yalnızca kullanılmayan kural tabanlı misafir motorunda vardı.

## Karar

1. `SUGGESTED_FACETS`'a `recipient` (kimin için) ve `occasion` (vesile) eklenir. Politika ağırlıkları
   `recipient` 0,90 ve `occasion` 0,80 (genel ihtiyaçta ürün türünden yüksek). Sorup sormamaya yine
   `decideClarification` karar verir; yeni konu, ardışık soru sınırı ve atlama kuralları değişmez.
2. `CHAT_INSTRUCTIONS`: ürün türü yerine ihtiyaç söylenmişse tür tahmin edilmez; tek, kısa, ihtiyaç
   odaklı soru sorulur, seçenekler ürün türü değil alıcı/vesile/amaçtır. Söylenen kısım tekrar
   sorulmaz; alıcı ve vesile biliniyorsa arama yapılır.
3. `MODEL_QUESTION_INSTRUCTIONS`: yeni iki facet tanımlanır.
4. Model yine yalnızca niyet çıkarır; çağrı sayısı, `api_usage`, bayraklar ve şema anahtarları aynıdır
   (`CHAT_MODEL_QUESTION`, `CHAT_CLARIFY_POLICY`). Migration yok.

## Reddedilen

- **`SearchIntent`'e ayrı `need` slotları:** cevap zaten modelin yamasıyla sorguya girer; slot
  eklemek intent birleştirme, saklama ve arama adaptörüne dokunur. Gerçek trafikte alıcı/vesile
  bilgisinin sorgu dışında ayrıca gerekmediği görülürse ayrı kararla eklenir.
- **Misafir motorunun alıcı/vesile sorularını sohbete taşımak:** 0074 ve 0245'te reddedilen yol.
- **Üst üste soru sınırını 3'e çıkarmak:** ölçüm olmadan sürtünmeyi artırır; sınır 2 kalır.

## Ölçüm

Model çağrısı gerektiren kalite ölçümü yapılmadı; yalnızca birim testleri (facet doğrulaması, kapı
kararı). Canlıda `[sohbet] clarify_policy` izindeki `suggested` facet sayıları izlenir.
