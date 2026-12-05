# 0241 — PttAVM eklenti toplaması

0239 üzerine kurulur.

## Karar

- Ürün, kategori ve arama sayfaları `window.__staticRouterHydrationData` verisinden okunur.
  Oturum belirteci ve kullanıcı alanları okunmaz.
- Satış fiyatı `regularPrice`; indirimli değer sayfada "Sepete Özel" olduğundan sepet fiyatıdır.
- GTIN alınmaz (`barcode` alanı satıcı kodu taşıyabiliyor).
- Liste sayfalaması yok: gömülü veri `?page=2` adresinde de 1. sayfayı taşıyor. Şablonda sayfa
  numarası atılır; başka sayfaya ait veri kayıt üretmez.
- İzin: kullanıcı beyanı (4 Aralık 2026), Trendyol ile aynı koşullar; belge incelenmedi.
- PttAVM sunucu isteklerini 403 ile reddediyor (0121): yalnız yöneticinin açtığı sayfa okunur,
  engel aşılmaz.

## Reddedilen

- JSON-LD fiyatı (sepet fiyatıdır). Sayfalama için ek istek.

## Açılış adımları

`feeds ensure-merchant --profile pttcollect:pttavm`, `PTTAVM_COLLECTION_ENABLED=true`,
`collection_source.enabled=TRUE`, eklentiyi güncelleme, tek sayfayla ilk koşu.
