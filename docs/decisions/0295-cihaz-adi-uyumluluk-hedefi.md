# 0295 — Aksesuar başlığındaki cihaz adı uyumluluk hedefidir

## Karar

Mevcut kural derleyicisine (karar 0225) konumsal kanıtlar eklendi; yeni motor yok.

- `for_type`: "X for iPhone …" artık telefon/tabletin her sınıfında geçerli.
- `compat_type`: "iPhone 15 ile uyumlu … X" / "… için X"; yalnızca cihazdan ayrı satılan sınıflar
  (kılıf, tutucu, stand, tripod, çanta, kamera bağlantısı).
- `tail`: başlık sınıf sözüyle (ve yalnızca ölçü/renk/adet ile) bitiyorsa ürün odur
  ("… Telefon … Mini Tripod 28cm Siyah"); tutucu, stand, tripod, çanta, kamera bağlantısı.
- Telefon türüne `bag` ve `camera_mount` sınıfları eklendi.
- Kapasiteli başlıkta "Kutu İçeriği …" satış paketidir, aksesuar sayılmaz.
- "for / compatible with … iPhone·iPad·phone" sınıf sözü olmadan da aksesuardır (global `accessory`
  kuralı; canlı kontrolde yabancı başlıklarda görüldü).
- `tail` ölçüsü boşluklu da yazılabilir ("28 cm"; canlı başlık böyleydi).

- "compatible with <cihaz>" başlığın " with " kesmesine girmez (TS, SQL, Python): kesme kuralı
  uyumluluk hedefini kutu içeriği sanıp atıyordu.

## Gerekçe

Zayıf yüzeyler başlıkta cihaz sözü ("telefon", "iPhone") geçince devre dışı kalıyordu; tripod, bracket
ve telefon çantası ana ürün sayılıyordu. Cihaz sözü çoğu aksesuar başlığında uyumluluk hedefidir.

Kamera, batarya, ekran gibi sözler telefon özelliği de olabildiği için yeni kanıtlara alınmadı.

## Reddedilen

- Görülen üç başlık için özel negatif kelime: aynı hata başka başlıkta geri gelir.
- Cihaz sözü geçen her başlıkta sınıf sözünü aksesuar saymak: gerçek telefonları eler.

## Bilinen sınır

- Kanıtı olmayan belirsiz başlık ana ürün kalır.
- "Note 13 Güçlü Batarya …" gibi model adından hemen sonra batarya sözü, bu karardan önceki
  bitişiklik kuralıyla aksesuar sayılır; bu karar onu değiştirmez.
- Yeni atomlar ancak deploy sonrası yeni kural sürümü yayınlanınca etkin olur.
