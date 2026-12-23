# 0254 — Ortak masonry + akıllı ürün görseli (Keşfet ve sohbet)

**Karar.** Keşfet ve sohbet ürün sonuçları tek ortak `MasonryGrid` (`apps/web/app/lib/masonry/`) kullanır.
Sütunlar: Keşfet sayfa genişliğine göre 2/3/4/5 (`page`); sohbet kapsayıcı genişliğine göre (`fluid`,
container query, en az 2 sütun). Kartlar `ProductCard` ve `DiscoverCard`'dır; sohbette ürün adı, fiyat,
mağaza etiketi ve kaydet/menü eylemleri aynen durur (`ProductCard` yalnızca `smartMedia` bayrağı aldı).

**Akıllı görsel.** Yalnız ekrana gelen kartlar için, tarayıcıda: görsel 96 px'lik canvas'a çizilir, kenar
halkası homojen (veya şeffaf) ise arka plan rengi ayrılır ve ürünün sınırlayıcı kutusu bulunur
(`smart-image-analysis.ts`). Çerçeve (`smart-image-frame.ts`): kutu %8 payla genişletilir, kart oranı ürünün
gerçek oranından çıkar (0,66–1,4 aralığında; sabit/rastgele oran yok), yakınlaştırma en çok 1,6x, kutu
yalnızca genişletilir (ürün kesilmez). Kutu oranı = çerçeve oranı olduğundan görsel esnemez. Karmaşık arka plan,
boş/dolu görsel, oran sınırına takılma, CORS izni yok veya zaman aşımı: orijinal görsel ve doğal oran.
Orijinal görsel hiç değiştirilmez; analiz için ayrı bir `Image` yalnızca okunur.

**Önbellek ve maliyet.** Sonuç bellekte ve `localStorage`'da (en çok 400 kayıt, yalnızca oran + kutu; kişisel
veri yok) tutulur; önbellekli görsel ilk boyamadan önce çerçevelenir (CLS yok). Eşzamanlı en çok 2 analiz,
boşta çalışır; toplu iş, sunucu, model, ücretli API ve şema değişikliği yoktur (kural 1, 5). Akış
`localStorage`'a bağlı değildir.

**Gerekçe.** Şema/sunucu değişikliği olmadan, tembel ve ücretsiz. HB, AliExpress, Trendyol (dsmcdn) ve n11
CDN'leri `Access-Control-Allow-Origin: *` verir (curl ile doğrulandı); diğer kaynaklarda analiz sessizce atlanır.

**Reddedilen.** Sunucuda görsel çekip analiz etmek (SSRF yüzeyi, bant genişliği, migration); toplu ön işleme
(milyonlarca ürün); kategori bazlı sabit oran; `crossOrigin` özniteliğini gösterilen görsele koymak (CORS vermeyen
kaynakta görseli kırar).

**Sınırlılık.** Önbellek tarayıcı başınadır; ilk görüntülemede doğal oran → kırpılmış oran geçişi bir kez
yaşanır. Çok açık renk/düşük kontrastlı ürünlerin kenarı eşik altında kalabilir; pay ve 1,6x sınırı bunu
tolere eder, kesin güvence değildir.
