# 0271 — Karşılaştırma yönlendirmesi

## Sorun

"MacBook Air M4 mü M5 mi?" mesajında görsel karşılaştırma (0268) çıkmıyordu. Üç ayrı neden:

1. Tespit "hangisi", "fark" ya da "karşılaştır" sözcüğü istiyordu; yalın "A mı B mi?" karşılaştırma sayılmıyordu.
2. Niyet metni iki seçeneği birleştiriyordu ("MacBook Air M4 M5"). Hiçbir ürün ikisini birden taşımadığı için
   gevşetme `m4` ve `m5`'i atıp yakın sonuç gösteriyordu.
3. Karşılaştırma yalnız tam sonuç modunda çizildiği için yakın sonuçta hiç görünmüyordu.

## Karar

`CHAT_COMPARE_SAFE=on` iken (yeni bayrak yok):

- "A mı B mi?" ve "A vs B" de karşılaştırmadır: tek cümle, 2–3 seçenek, ürün adı olabilecek sözcükler.
- Seçenekler **ayrı** aranır. Ortak sonek ve ürün ailesi her seçeneğe eklenir; niyetteki tek marka uygulanmaz.
- Yalnız seçeneğin kendisi olan ürünler alınır (tüm belirteçler başlıkta; aksesuar ve uyumluluk hedefi değil).
  Sonuçlar sırayla karıştırılır, böylece ilk sonuçlarda her seçenek vardır. Temsilci ürün, ilk eşleşmenin
  kategorisinden seçilir.
- Seçeneğin belirteci atılmaz. Model/kapasite içeren seçenek bulunamazsa diğeri gösterilir ve eksik olan
  yazıyla bildirilir. Hiçbiri bulunamazsa bugünkü arama çalışır.
- Model çağrısı eklenmez. Seçenek aramaları anlamsal sunumu (sorgu vektörü) atlar. Aynı anda en fazla iki arama.
- Snapshot yalnız eksik seçeneğin sıra numarasını saklar; seçenek metni saklanmaz.

Karşılaştırma aramasında liste yalnız karşılaştırılan seçeneklerin ürünlerinden oluşur.

## Reddedilenler

- Modelden seçenek listesi istemek: istem ve şema değişikliği gerektirir; ayrıştırma deterministik yeterli.
- Fallback merdivenini "VEYA" sorgusuna çevirmek: bütün aramaları etkiler.
- Research Planner pilotunu etkinleştirmek: kapsam dışı.
