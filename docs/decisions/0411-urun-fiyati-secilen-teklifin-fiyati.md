# 0411 — Ürün fiyatı, seçilen teklifin fiyatıdır

## Sorun
`product.min_price`, aramanın "en uygun teklif"i ve link araması stoğa bakmıyordu: tükenmiş ucuz
teklif karta, bütçe süzgecine ve listelere taşınıyor, ürün sayfası ise başka fiyat gösteriyordu.

## Karar
- Seçim sırası: stokta → stoğu bilinmiyor → tükenmiş. Grup içinde kargo dahil toplam, eşitlikte
  mağaza güveni, sonra teklif kimliği. Gösterilen ve süzülen tutar o teklifin **kargo hariç** fiyatıdır.
- TL teklifi yurt dışından önce gelir. Yurt dışında kargo bilinmez; kurla çevrilen ürün tutarı kıyaslanır.
- Hepsi tükenmişse son bilinen fiyat korunur; satın alınabilir diye sunulmaz.
- SQL'deki tanım `offer_stock_tier` + `offer_total` (0178), TypeScript'teki `stockTier`; parite testi
  `packages/db/test-fixtures/purchasable-price-cases.json` tablosunu TS ve Python'da koşar.
- En düşük fiyat sıralaması stok sırasını kullanır: stoğu bilinmeyen artık tükenmişle aynı yerde değil.
- `product.min_price` kolonunun adı değişmez (geriye uyumluluk). `price_point` ve bütçe süzgecinin
  anlamı değişmez.

## Sonuç
0118'de `in_stock = true` yazılan bilinmeyen stoklu teklifler (Trendyol) seçimde ve fiyat
sıralamasında artık "bilinmiyor" sayılır.

## Reddedilen
- Gösterilen tutara kargo eklemek: bütçe süzgecinin ve kartın anlamı değişirdi.
- Kuralı her sorguda ayrı yazmak: sapma kaçınılmaz.
- Tükenmiş ürünlerin fiyatını silmek: son bilinen fiyat bilgidir.

## Kapsam dışı (ayrı iş)
Boyut düzeyi (Shopify en ucuz boyutu stoktan bağımsız alıyor); tükenmiş kartların görünümü;
`min_price`'ın güncelliği doğrulanamayan teklifleri sayması; `in_stock_count`'un "bilinmiyor"u
tükenmiş gibi göstermesi (kitaplık, Keşfet, Trendler).
