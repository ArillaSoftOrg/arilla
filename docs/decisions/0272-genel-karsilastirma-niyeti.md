# 0272 — Genel karşılaştırma niyeti

## Sorun

"Samsung S24 mü S25 mi?" çalışırken "Samsung S24 ve S25 farkı ne?" sıradan aramaya düşüyordu: "ve" ayraç
sayılmıyordu, niyet metni `Samsung S24 S25 farkı` oluyor, "farkı" atılınca iki modeli birden yazan bir kılıf
eşleşiyordu. Aynı anlamdaki ifadeler cümle kalıbına göre farklı davranıyordu.

## Karar

Üç ayrı sorumluluk (`CHAT_COMPARE_SAFE`; yeni bayrak ve model çağrısı yok):

1. **Niyet** (`compare-intent.ts`): sinyal (fark/karşılaştır/kıyas/vs; hangisi; iki soru eki; "yerine" ya da
   geçiş sorusu), ayraçlar ve model kimliği (rakamlı sözcük) çevresinde seçenek. Sinyal yoksa "ve/ile/veya"
   karşılaştırma değildir. Modelden sonraki konu sözcükleri ("kamera", "fiyat") seçeneğe girmez.
2. **Bağlam** (`compare-context.ts`): tek model söylendiyse eş, önceki kullanıcı mesajlarından yalnız aynı
   seriden (harf öneki) tek aday varsa alınır; yoksa tahmin edilmez ve sorulur. Ölçü ve özellik sayıları
   ("5G", "2 kişilik", bütçe) model sayılmaz.

Açık koşullar korunur: fiyat ve renk niyet alanlarından, tek yazılan kapasite bütün seçeneklerde, "sıfır" /
"yenilenmiş" başlıktaki durum ifadesine göre uygulanır.
3. **Arama** (`compare-routing.ts`): model adlandıran karşılaştırma başarısız olsa da birleşik aramaya düşmez.
   Cihaz karşılaştırmasında aksesuar kategorisindeki ürün, aksesuar istenmedikçe alınmaz.

Adlandırılmış model karşılaştırmasında sohbet turu: gösterilen ürünlerden cevap yazılmaz (diğer model
aranmamış olabilir) ve model soru sorarsa tur aramaya çevrilir. Model çağrısı tur başına yine birdir.

## Reddedilenler

- **Mevcut model çağrısının şemasına seçenek listesi eklemek:** ifade çeşitliliğini en iyi bu karşılar, ama
  istem bütün turları etkiler, sonuç deterministik değildir ve gerçek modelle ölçüm gerektirir. Kural tabanlı
  ayrıştırma yetmezse sonraki aday budur.
- **IntentV2'yi genişletmek:** tek sorguyu filtrelere çevirir, sohbet bağlamı yoktur; sohbette yalnız saklı
  yorumu okur, yeni yorum için ek çağrı gerekir.
- **Cümle kalıbı başına regex:** her yeni ifade yeni kural ister.
