# 0407 — Mobil ürün sayfası teklif görünümünü yalnız çizer

## Karar

- `apps/mobile` ürün ekranı `offerView`'u (karar 0405) çizer: başlık fiyatı, kaynak ve kur satırları,
  boyut seçimi, ana çıkış, yurt içi teklifler, ayrı bölümde yurt dışı teklifler.
- Mobilde fiyat, stok, kargo, kur, fark, sıralama ve boyut ayrımı hesabı yoktur. Boyut seçimi
  `?boyut=` ile sunucudan yeniden okunur.
- Sunucu `offerView` vermezse eski kurallar yeniden kurulmaz; kullanıcı web sayfasına yönlendirilir.
- `scripts/offer-view.test.mjs` sözleşmedeki her alanın ekranda kullanıldığını ve ekranda tutar
  biçimlemesi olmadığını denetler.

## Web'den bilinçli farklar

- Mağaza tablosu yerine teklif kartları (dar ekran); fark "Fark: …" diye yazılır.
- Web'in sabit alt çubuğu, fiyat geçmişi grafiği ve stok alarmı yoktur (sonraki aşamalar).
- Paylaş, fiyat alarmı kurma ve sorun bildirme bu aşamanın kapsamında değildir.

## Reddedilen

- Mobilde satırları `offers` alanından kendisi dizmek: ikinci bir iş kuralı doğurur.
