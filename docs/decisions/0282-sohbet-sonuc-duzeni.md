# 0282 — Sohbet sonuç düzeni ve kompakt önizleme

## Karar
- "Filtreleri düzenle" düğmesi sohbetten kalktı. Niyet, bütçe ve bağlam arka planda aynen çalışır;
  filtreler doğal dille belirlenir.
- Sekme adları: Seçtiklerimiz / En İyi Fırsatlar / En İyi Eşleşmeler. Sıralama algoritmaları ve
  `?sirala=` değerleri değişmedi.
- Sıra: yanıt -> ürün sayısı + (kapalı) araştırma adımları -> notlar -> sıralama -> ızgara +
  "Tüm N sonucu gör" -> alternatifler -> değerlendirme -> takip önerileri ("Farkları açıkla" bu bölümde, diğer önerilerle aynı çip tasarımında).
  Sıralama doğrudan ızgaranın üstündedir.
- Izgara tek parçadır (eski 4 kartlık bölme ve araya giren aksiyon kalktı). `ChatResultPreview`
  ilk 9 kartı tamamen, sonrakilerin üst bölümünü şeffaftan sayfa zeminine solan gradyanla gösterir;
  ortada kapsül "Tüm N sonucu gör" düğmesi vardır. Yükseklik gerçek kart ölçülerinden hesaplanır
  (`planPreview`), sabit piksel yoktur; N, DOM'daki gerçek kart sayısıdır (internet kartları dahil).
- Kırpılan kartlar `inert`tir (klavye/ekran okuyucu görmez); kutu `overflow: clip` ile
  programatik kaydırılamaz. Açılınca kartlar yer değiştirmez, kaydırma kaymaz, odak ilk yeni karta geçer.
- 9 ve daha az kartta gradyan ve düğme yoktur.

## Gerekçe
Ürün geleneksel e-ticaret değil doğal dil asistanıdır; filtre paneli bunu bozuyordu. 4 kartlık bölme
ızgarayı kırıyor, ortada tek kart bırakıyordu.

## Reddedilen
- Sabit piksel yüksekliği ya da 9 kartın eşit yükseklikte olduğu varsayımı: görsel oranları değişir.
- Gizli kartları DOM'dan çıkarmak: açılışta yeniden sıralama ve kayma yaratır.
