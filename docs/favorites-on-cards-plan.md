# Plan: bütün ürün kartlarında favori (web ve native mobil)

Durum: **öneri, onay bekliyor.** Bu belge kod değiştirmez. Kart yayılımından (karar 0399) ayrı yürür.

## Amaç

Keşfet, arama, Trendler, Fiyatı Düşenler, Fırsatlar, ana sayfa, geçmiş ve alternatif kartlarında,
sohbet kartındakiyle aynı kalp: aynı simge, dolu/boş durumu ve animasyon.

## Mevcut altyapı (yeniden kullanılır)

| İhtiyaç | Bugün |
| --- | --- |
| Veri | `saved_item (user_id, product_id)`, benzersiz kısıtlı |
| İş kuralı | `packages/core/src/account/saved-items.ts`: `saveItem`, `removeSavedItem`, `listSavedItems` |
| Web yazma | ürün sayfası `saveItemAction`, sohbetin kaydetme eylemi |
| Mobil yazma | `POST /api/mobile/v1/library`, `DELETE /api/mobile/v1/library/{id}` |
| Web görünüm | `ChatCardSave` (`HeartIcon`) |
| Mobil görünüm | `FavoriteHeart` (220 ms geçiş, ölçek yayı, hareket azaltma duyarlı) |

Migration gerekmez.

## Gereken değişiklikler

1. **core:** `listSavedProductIds(db, userId, productIds)`; tek sorgu, mevcut benzersiz indeksten okur.
2. **Web:** kartlardaki ürün kimliklerini toplayan tek sağlayıcı (`SavedProductsProvider`). Sayfa
   çizildikten sonra oturum açmış kullanıcı için **sayfa başına tek** istek yapar; sonradan yüklenen
   kartlar için yalnız yeni kimlikleri sorar. Kart başına istek yoktur.
3. **Web:** `ChatCardSave` sohbetten ayrılıp paylaşılan `SaveHeart` olur; sohbet de onu kullanır.
4. **Mobil API (yalnız ekleme):** `GET /api/mobile/v1/library/ids` yalnız kimlikleri döndürür. Bugün
   kalbin durumu için bütün kitaplık okunuyor. Eski uygulama etkilenmez.
5. **Mobil:** `ProductCard`/`ProductGrid` kalbi varsayılan olarak `FavoriteHeart` ile çizer; durum tek
   ortak kaynaktan gelir ve ürün sayfasıyla eşit kalır.
6. **Analitik:** mevcut `save_item` / `remove_saved_item` olayları; yeni olay adı yok. `docs/events.md`
   içindeki "yer" listesi güncellenir.
7. **Parite:** web ve mobil için aynı kimlik kümesiyle parite testi; `docs/mobile-parity.md`.
8. **Karar kaydı:** 0399'daki "Keşfet ve Fiyatı Düşenler'de favori yok" istisnasını kaldıran yeni karar
   (numara uygulama sırasında alınır).

## Kalp çıkmayacak kartlar

Katalog ürün kimliği olmayan kartlar (internet araması, canlı alışveriş, ikinci el, dış bağlantı)
kaydedilemez: `saved_item` yalnız `product` satırına bağlanır ve bu sonuçlar saklanmaz (karar 0102,
0323). Bunları kaydetmek ayrı bir ürün ve hukuk kararıdır.

## Performans

- SSR ve SEO sayfalarının HTML'i kullanıcıya göre değişmez; önbellek davranışı korunur.
- Anonim ziyaretçi: **ek istek ve sorgu yok.**
- Oturumlu kullanıcı: sayfa başına 1 istek, 1 indeksli sorgu (en çok birkaç yüz kimlik; istek başına
  sınır 200).
- Kalp görselin üstünde mutlak konumludur; yer açmaz, CLS beklenmez.
- İstemci maliyeti: ızgara başına bir sağlayıcı ve kart başına küçük bir düğme. Uygulama PR'ında
  Keşfet ve arama için JS boyutu, CLS ve LCP önce/sonra ölçülür.

## Açık soru

Anonim ziyaretçi kalbe basınca ne olsun? Kaydetme her zaman hesap ister (karar 0002).
Öneri: sayfa açılışında hiçbir pencere yok; yalnız **basınca** ürün sayfasındaki "Kaydet" ile aynı giriş
akışı açılır ve girişten sonra aynı sayfaya dönülür.

## Teslim sırası (her biri ayrı PR, merge onayla)

1. core + web sağlayıcı + `SaveHeart` (arama, Keşfet, ana sayfa).
2. Trendler, Fiyatı Düşenler, Fırsatlar, geçmiş, alternatifler.
3. Mobil API ucu + native kartlar + parite testi.

Kartların yeni karta geçmemiş ekranlarında kalp, o ekranın yayılım aşamasından sonra eklenir.
