# 0268 — Güvenli, görsel ürün karşılaştırması

Bayrak: `CHAT_COMPARE_SAFE` (yalnız `on`; varsayılan kapalı).

## Karar
- Karşılaştırma modelsizdir. İki yerde çizilir:
  1. Kullanıcının mesajı karşılaştırma isteğiyse ("A mı B mi hangisi") arama bloğunun üstünde:
     adlandırılan seçeneklerle eşleşen gerçek ürünlerin kartları, fiyat farkı, tablo.
  2. Doğrulanan bir sonuç cevabı 2–3 ürüne dayanıyorsa (karar 0270) o kartların altında.
- Sayfa çizilirken, gösterilen ürünlerden senkron hesaplanır: ek sorgu, yazım ve yoklama yoktur.
- Yalnız doğrulanabilir alanlar: fiyat, marka, mağaza, teklif sayısı, başlıktaki ayırt edici rakamlı
  değerler. Bilinmeyen "Belirtilmemiş"tir. Kazanan, "en iyi" ya da öneri gerekçesi yoktur.
- Seçenek eşleşmezse, marka belirsizse ya da iki seçenek aynı ürüne düşerse karşılaştırma çizilmez.
- Ürün listesinin sırası değişmez.

## ADR 0251'e dar istisna
0251 asistanın analiz bloklarını kaldırmıştı. Kullanıcı onayıyla yalnız şu ikisi istisnadır: gerçek
tur olaylarından üretilen araştırma çizelgesi (karar 0266) ve bu doğrulanmış karşılaştırma gösterimi.
Genel yapay zekâ analiz bloğu geri gelmez.

## Reddedilen
- Pilotun `analysis:1` satırına yazıp `ChatAnalysisBlock` ile yoklaması: saf bir hesap için gereksiz
  yazım, gecikme ve eski analiz bloğunun geri gelmesi.
