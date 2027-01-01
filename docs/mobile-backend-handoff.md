# Mobil için backend devir notu

Mobil işi sırasında bulunan, `/api/mobile/v1` değişikliği gerektiren farklar. Mobil ekibi API'yi
kendiliğinden değiştirmez; her madde ayrı onayla ele alınır. API yalnız eklemeyle değişir (karar 0390).

> 1 Ocak 2027: teklif, fiyat, stok, kur ve varyant kuralları `packages/core`'a taşındı
> (karar 0404).
>
> 1 Ocak 2027: `productDetail` web'in teklif görünümünü `offerView` olarak döndürüyor (karar 0405).
> 1, 2 ve 5. maddeler kapandı: mobil ürün ekranı `offerView`'u çiziyor (karar 0407); cihaza yeni
> derlemeyle ulaşır. Dağıtılmış
> uygulamada düzelenler: bilinmeyen stok "Stokta yok" yazmaz, başlık fiyatı web ile aynıdır.

## 1. Stoğu bilinmeyen teklif mobilde "Stokta yok" görünüyor

- Web: ana çıkış stokta olan teklife, yoksa stoğu **bilinmeyen** teklife gider ve lime olur
  (karar 0130; `apps/web/app/urun/[slug]/page.tsx`, `primaryOffer`).
- Mobil: `MobileOffer` yalnız `inStock` taşır (`packages/core/src/mobile/contract.ts`);
  `productDetail` (`apps/web/app/api/mobile/v1/_lib/catalog.ts`) `stockUnknown` alanını düşürür.
  Uygulama "Stokta yok" yazar ve düğmeyi nötr bırakır.
- Öneri: `MobileOffer`'a isteğe bağlı `stockUnknown: boolean` eklemek. Eski uygulama alanı yok sayar.
- Kanıt: kod incelemesi. Ekranda denenmedi.

## 2. Yurt içi teklifler stokta değilken yurt dışı teklif mobilde lime oluyor

- Web: TL teklifi varsa ana çıkış her zaman TL tekliflerinden seçilir; stokta değilse dolu lime
  olmayan "mağazada kontrol et" düğmesidir. Yurt dışı teklif yalnız hiç TL teklifi yokken başlığa
  çıkar (karar 0127).
- Mobil: sunucu yurt dışı teklifleri `inStock: true` ile listeye ekler; uygulama ilk stoktaki teklifi
  lime yapar, yani yurt dışı teklifi seçer.
- Öneri: `MobileOffer`'a isteğe bağlı `primary: boolean` eklemek; web'in kuralı sunucuda uygulanır
  ve mobil yalnız bunu çizer. 1. maddeyi de çözer.
- Kanıt: kod incelemesi. Ekranda denenmedi.

## 3. Misafir araması ilgisiz ürün döndürüyor ve yavaş

1 Ocak 2027, üretim, `POST /api/mobile/v1/guest/search` (modelsiz yol). Her sorgu bir kez ölçüldü.

| Sorgu | Süre | Gözlem (ilk 6 sonuç) |
|---|---|---|
| `kot pantolon` | 3,0 sn | 3 spor ayakkabı, 2 parfüm (Jean Paul Gaultier), 1 jean pantolon |
| `iphone` | 6,6 sn | Robot süpürge ve akıllı bileklikler ilk üç sırada; iPhone yok |
| `siyah deri ceket` | 8,3 sn | Yelekler ve rengi başlıktan anlaşılmayan ceketler karışık |

Arama `apps/web/app/sohbet/guest-search.ts` üzerinden web misafir sohbetiyle ortaktır. Web ekranında
ayrıca denenmedi. Arama kalitesi işi `CLAUDE.md` "Arama kalitesi standardı"na tabidir.

## 4. Sohbet aramasında ürün isabeti zayıf

1 Ocak 2027, üretim, giriş yapmış normal hesap, mobil sohbet, tek gönderim:
`siyah kadın sırt çantası`. 5 ürün (Hepsiburada 2, Trendyol 1, AliExpress 2), 8,4 sn.

- İlk sonuç "Laptop Sırt Çantası ... Üniversite Öğrenci Çantası"; "kadın" niteliği yok.
- İkinci sonuç ayakkabı bölmeli spor/seyahat çantası.
- Bir AliExpress sonucunun görselinde kırmızı çanta, bir diğerinde çantayı takan bir erkek var.

Tek sorgu, tek ölçüm; genel başarı hakkında sonuç çıkarılmaz. Düzeltme `CLAUDE.md` "Arama kalitesi
standardı"na tabidir.

## 5. Ürün ayrıntısının başlık fiyatı ve boyut ayrımı

- Yalnız yurt dışı teklifi olan üründe mobil başlık "Fiyat mağazada" yazar; web döviz fiyatını,
  TL karşılığını ve kur notunu gösterir.
- Mobil başlık kargo dahil toplamı, web ürün fiyatını (kargo ayrıca) gösterir.
- Mobil, farklı beden/boyut satan teklifleri tek listede kıyaslar (web: karar 0033).
- Öneri: `productDetail`, `buildProductOfferView` sonucunu yalnız eklemeyle döndürür.
- Kanıt: kod incelemesi. Ekranda denenmedi.
