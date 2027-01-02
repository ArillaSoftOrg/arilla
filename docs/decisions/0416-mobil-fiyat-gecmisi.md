# 0416 — Mobil fiyat geçmişi: tek sunum modeli

## Karar

- Grafiğin dönemleri, uç değerleri, boşlukları, eksenleri ve cümleleri tek modülde kurulur:
  `apps/web/app/lib/price-history-presentation.ts` (teklif görünümüyle aynı kalıp, karar 0405).
  Web grafiği ve `GET /api/mobile/v1/products/{slug}` aynı modeli okur; mobil yalnız çizer.
- API alanı `priceHistory` yalnız eklemedir; `?boyut=` teklif görünümüyle aynı seriyi seçer.
- Mobil yalnız takip ettiğimiz mağazaların gözlemlerini (`price_point`) alır. Web'in Cimri piyasa
  serisi (`market_price_day`, karar 0385, 0402) mobile gönderilmez.

## Gerekçe

Dönem seçimi, boşluk eşiği ve "güncel doğrulanamadı" kuralı iki yerde yazılırsa ayrışır.

## Reddedilen alternatif

Ham noktaları gönderip hesabı uygulamada yapmak: kural ve cümle kopyası gerekir, eski sürümler
güncellenemez.
