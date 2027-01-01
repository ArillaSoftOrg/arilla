# 0405 — Mobil API web ile aynı teklif görünümünü gönderir

## Karar

- `GET /api/mobile/v1/products/{slug}` yanıtına yalnız ekleme olarak `offerView` alanı eklendi ve
  isteğe bağlı `?boyut=` parametresi (web'deki değerle aynı) kabul edilir.
- Teklif, fiyat, stok, kargo, kur, varyant ve mağaza karşılaştırması `getProductOfferData` ve
  `buildProductOfferView`'dan (`packages/core`, karar 0404) gelir. Cümleler ve bölümlerin görünme
  kuralı `apps/web/app/lib/offer-presentation.ts` içindedir; web sayfası ve mobil API onu kullanır.
- `offers` alanı dağıtılmış uygulama için kalır. İki düzeltme: bilinmeyen stok artık `inStock: true`
  döner (uygulama "Stokta yok" yazmaz, karar 0130) ve `product.price` web sayfasının başlık fiyatıdır.
- Migration yoktur. Fiyat geçmişi bu yanıtta yoktur (sonraki aşama).

## Gerekçe

Metin istemcide kurulsaydı stok, kur ve fark kuralları üç platformda ayrışırdı. Hazır metin, eski
uygulama sürümlerinde de sunucudan düzeltilebilir. Parite testi
(`offer-parity.integration.test.ts`) sayfayı render edip API cümlelerini sayfada arar.

## Reddedilen

- Ham tutar ve bayrak gönderip cümleyi mobilde kurmak: ikinci bir iş kuralı doğurur.
- `offers` listesini yeniden biçimlemek: dağıtılmış uygulamayı bozar.

## Bilinen sınır

Dağıtılmış eski uygulama boyut ayrımı yapmaz: `offers` mağaza düzeyindedir. Boyutlu karşılaştırma
`offerView` okuyan sürümde (3. aşama) görünür.
