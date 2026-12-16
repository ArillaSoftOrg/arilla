# 0311 — Genel bilgi sorusu sonuç-cevap hattında kaybolmaz

## Bulgu (canlı, 16 Ara, kullanıcı 1)
"Lidar ile kamera navigasyonu arasındaki fark nedir?" → yorumlayıcı `answer` kipine girdi (`looksLikeResultQuestion`
ön süzgeci "fark/nedir" ile ürün gerçeklerini yükledi); ürün kanıtı soruyu cevaplamadığı için doğrulayıcı cevabı
reddetti ve modelsiz ürün özetine düşüldü ("Ürünleri karşılaştırmalı yorumlayamadım; elimdeki 6 ürüne göre özet…").
Genel bilgi (Director rehberi) bu kipte hiç istenmiyordu. Yönlendirici de çağrılmadı (yorumlayıcı `answer` yazdı).

## Karar
1. Sonuç-cevap kipinde de rehber (genel bilgi) istenir (aynı çağrı, ek çağrı yok).
2. Ürün kanıtıyla doğrulanmış cevap varsa o gösterilir (rehber yok). Doğrulanamayan cevap + rehber varsa: tek sabit
   kaynak cümlesi ("elimdeki ürün bilgilerinden değil, genel bilgiyle cevaplıyorum") + rehber; ürün özeti yok.
3. Rehber yoksa eski modelsiz özet (davranış değişmez).
## Reddedilen
- Ön süzgeç regex'ini genişletmek/daraltmak (yeni kelime listesi).
