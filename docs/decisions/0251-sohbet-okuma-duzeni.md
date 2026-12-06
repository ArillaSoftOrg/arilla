# 0251 — Sohbet okuma düzeni

Tarih: 6 Aralık 2026. Bağlı: 0200/0201 (blok düzeni), 0234 (analiz), 0246 (takip önerileri).

## Sorun
Canlıda "iphone 15 128 gb": gönderilen metin sonuç gelince görünüyordu; yanıt gelince sayfa en alta kayıyordu;
çiplerde "telefon" ve "Beden: 128 gb" görünüyordu; öneri çipleri ve değerlendirme metni kartları bölüyordu;
3 sütunda ilk blok 3+1 kartla bitiyordu.

## Karar
1. Gönderilen metin sunucu dönmeden hemen görünür (`pending`; `lastSeq` ilerleyince kalkar).
2. Yanıt gelince otomatik kaydırma yok; yalnız kullanıcı gönderince ve sayfa açılışında. "Yeni yanıt" düğmesi kalır.
3. Kategori çipi gösterilmez; `128 gb` gibi değerler "Depolama: 128 GB" etiketlenir (filtre mantığı aynı).
4. "Bu aramaya dön" kaldırıldı. Sonuç arama süre sınırı 15 → 45 sn (kullanıcı beklemeyi tercih ediyor).
5. Sıra: ilk 3 kart, (Farkları açıkla), 3 kart, "Tüm N sonucu gör", takip önerileri, geri bildirim soruları.
6. Olgusal değerlendirme metni ve model analizi bloğu gösterilmez; analiz için model çağrısı da yapılmaz
   (`CHAT_ANALYSIS` fiilen etkisiz; bayrak ve çekirdek kod duruyor).

## Sınırlar
- 2 sütunlu mobilde 3'lü blok 2+1 biter.
- 45 sn sınırı yavaş aramalarda bekleme süresini uzatır; yavaşlığın kendisi çözülmedi.
