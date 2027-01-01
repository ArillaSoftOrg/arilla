# 0400 - Mobil ürün kartı "Sade Raf"

**Karar:** Mobil uygulamanın tek ürün kartı (`apps/mobile/src/ui/products.tsx`) karar 0399 düzenini
kullanır: kutusuz, 20 px köşeli mat zeminde iç boşluklu görsel; marka, en çok iki satır ad,
17 px / 700 fiyat, mağaza ya da "N mağaza". Kayıtlı üründe görselin sağ üstünde nötr dolu kalp durur.
Görselsiz üründe temaya uyan nötr yer tutucu çizilir. Yer tutucu marka adları yazılmaz.

- Yalnız mevcut `/api/mobile/v1` alanları kullanılır; API değişmez.
- Web'den farklı olarak trend ayrıntısı ve "Benzer ürünler" şeridi de aynı kartı kullanır: mobilde
  ikinci bir kart yoktur.
- Mağaza satırı `source ?? meta`'dır. Web'den farklı olarak yurt dışı teklifte (`source` dolu)
  altına kur notu (`meta`) kesilmeden yazılır: mobil ürün sayfasında kur bilgisi yoktur.
- Native farklar: dokunma alanı en az 44 pt; erişilebilirlik yazı boyutunda tek sütun; ürün adı
  üstünde "imleç gelince" davranışı yoktur.

**Reddedilen:** Web bileşenini paylaşmak (React Native CSS modülü çizemez); kalbi tüm yüzeylere
eklemek (kayıt durumu o verilerde yok).
