# 0356 — Tek ortak danışman: ürün olan her cevapta değerlendirme

## Karar

Metin, fotoğraf, link, "benzeri" ve devam sorusu aynı danışman çekirdeğinden (`runAdvisorCall`) geçer.
Akış: niyet → arama/araştırma → gösterilecek kart kümesi → danışman → tek metin → kartlar.

- Danışman ürün olan her turda çalışır (0348'in "yalnız `goal=advice`" kuralının yerine). Niyet yalnız
  derinliği belirler: genel aramada en çok 2 öne çıkan seçim; karşılaştırmada ödünleşim; "kısa söyle" 1–2 cümle
  (danışman kapanmaz).
- Tam model aramasında aday kümesi yalnız o modelin ilanlarıdır; model başlıklarda yoksa bu söylenir,
  başka modele yönlendirilmez.
- Adaylar gösterilen listenin tamamından sunucuda seçilir (model çağrısı yok): sıralamada ilk 4, aynı
  modelin daha düşük fiyatlı ilanları, en düşük fiyatlı ilan; en çok 12.
- "Hangisini önerirsin?" yeni aramaya dönüşmez; gösterilen liste danışmana gider. Listede olmayan model
  anılırsa araştırma yolu kalır.
- Araştırma bilgi verir, öneri yazmaz; kapanış önerisinin yerini danışman alır ve kartlar onun
  değerlendirdiği kümeden çizilir. Araştırma tamamlanamazsa da değerlendirme verilir.
- Yalın fotoğraf ve link (benzeri/alternatif istenmediyse) ürünün kendisini araştırır ve onun ilanlarını
  değerlendirir (0354/0355'in "benzerleri araştırılır" kuralının yerine). Tanınmayan fotoğrafta 0354 sürer.
- Danışman açıkken arama turunda ayrı genel bilgi paragrafı yazılmaz (0308).

## Sınırlar

Bayraklar ve tavanlar değişmez (`CHAT_ADVISOR*`, kullanıcı başına saatlik 30, günlük 1500, 8 sn). Tavanda
ya da hatada modelsiz liste kalır. Canlı ürün sonuçları aynı çekirdeği kullanır ama 0324 sınırları
aynen geçerlidir: `CHAT_LIVE_ADVISOR` varsayılan kapalı, yalnız açık tavsiye isteği, ≤30 dk oturum kaydı,
veritabanına yazım yok; Google Search grounding kartları danışmana verilmez.

## Maliyet

Metin ve devam turu 2 model çağrısı; fotoğraf/link araştırmalı tur en çok 20 (1 + araştırma 18 + 1).

## Reddedilenler

Kaynak başına ayrı danışman; devam sorusunda yeni arama; ilk 8 ürünle sınırlı değerlendirme.
