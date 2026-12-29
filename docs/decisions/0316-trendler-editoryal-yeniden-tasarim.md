# 0316 - Trendler: editoryal keşif alanı, konu sistemi ve fiyatsız koleksiyon kartları

**Durum:** Kabul edildi. Aşama 1 (bu karar): yalnızca `/trendler` liste sayfasının sunumu. Migration yok.
**İlişkili:** 0077 (trend koleksiyonları), 0147/0149 (elle seçilmiş trendler, yönetim), 0158 (sitemap,
yapısal veri), 0263 (ana sayfa Trendler).

## Bağlam

`/trendler` kesitleri (`featured`, `now`, dört kategori, `seasonal`) aynı üç sütunlu kartlarla alt alta
diziliyordu; kartlar başlangıç fiyatı taşıyordu. `trend.category` CHECK ile beş değere bağlıdır
(`moda`, `guzellik`, `ev-yasam`, `ogrenci`, `genel`); "Öğrenci" kategori, "Genel" konusuzdu.

## Karar

1. **Hedef yapı (nihai):** sekmeler "Öne Çıkanlar" + 9 konu, bu sırayla: Moda & Aksesuar, Teknoloji,
   Ev & Yaşam, Güzellik & Bakım, Spor & Outdoor, Hobi & Eğlence, Anne, Bebek & Çocuk, Otomobil &
   Aksesuar, Evcil Hayvan. "Öne Çıkanlar" bir konu değildir; `trend.featured`'dan gelir.
2. **Temalar:** Öğrenci ve Sezonluk ana kategori değil, temadır. Sezonluk = `trend_type` seasonal ya da
   campaign (mevcut alan). Öğrenci için kalıcı tema alanı ayrı bir aşamada (migration) gelir.
3. **Genel kampanya koleksiyonlarına zorunlu konu atanmaz;** genel akışta ("Tüm koleksiyonlar") ve
   temalarında erişilebilir kalır.
4. **Boş konu gösterilmez:** sekme ve kesit yalnızca en az bir görünür koleksiyon varsa çizilir (görünürlük
   kuralı 0077 §5 aynıdır: yayında + `MIN_PUBLIC_TREND_PRODUCTS`).
5. **Kategoriye özel URL yok (şimdilik).** Sekmeler sayfa içi geçiştir; tüm koleksiyon bağlantıları sunucu
   çıktısındadır. `/trendler` tek kanonik sayfadır; `#trend-<anahtar>` çapası ilgili sekmeyi açar.
6. **Fiyat:** editoryal koleksiyon kartlarında başlangıç fiyatı gösterilmez. Ürün fiyatları ürün kartlarında
   ve ürün sayfasında korunur. `TrendSummary.startingPrice` core'da hesaplanmaya devam eder (ana sayfa
   kartı 0263 bu aşamada değişmez).
7. **Kapak kaynağı:** özel kapaklar yalnızca özgün yapay zekâ üretimi, kendi çekimlerimiz ya da ticari
   kullanım hakkı bulunan görsellerden gelir; mağaza görseli editoryal kapak yapılmaz. Özel kapak yoksa
   koleksiyonun ürün görsellerinden **kolaj** kullanılır (ürün görselleri bugünkü küçük resim kullanımıyla
   aynıdır). Kaynak/lisans kaydı ve yükleme ayrı aşamadadır.
8. **Geçiş dönemi konu eşlemesi** (yalnız sunum, tek adaptör `trend-taxonomy.ts`): `moda` → Moda &
   Aksesuar, `guzellik` → Güzellik & Bakım, `ev-yasam` → Ev & Yaşam; `ogrenci` → konu yok + Öğrenci
   teması; `genel` → konu yok. Kalıcı `topic`/tema alanı gelince yalnızca bu adaptör değişir.

## Aşama 1 kapsamı (bu karar)

- `/trendler` liste sayfası: minimal, lime alt çizgili sekmeler (seçili sekme ayrıca kalın ve mürekkep
  renginde; WAI-ARIA sekme deseni, ok tuşları, Home/End), büyük yatay öne çıkan kart, çerçevesiz
  koleksiyon kartları, kapaksız koleksiyonda ürün kolajı, asimetrik dergi ızgarası, tema şeritleri
  (Sezonluk, Öğrenci) ve "Tüm koleksiyonlar". JS yokken ilk sekme ve "Tüm koleksiyonlar" erişilebilir.
- Değişmeyenler: detay sayfası, ana sayfa Trendler bölümü (0263), yönetim paneli, veri modeli, sitemap ve
  JSON-LD (0158), URL'ler, curate, yayın eşiği.

## Reddedilen alternatifler

- Ortak `TrendCollectionCard`'ı değiştirmek: ana sayfa kartını (0263) da etkilerdi; liste sayfasına özgü
  kartlar `apps/web/app/trendler` altında tutuldu.
- Sekmeleri ayrı URL'lerle (`?kategori=`, `/trendler/<konu>`) sunmak: kalıcı SEO kararı ve `/trendler/<slug>`
  detay adresiyle çakışma riski; ertelendi.
- "Öne Çıkanlar"ı bir kategori değeri yapmak: veri modelini ikiye böler; `featured` yeterli.

## Revizyon 1 (görsel inceleme sonrası)

- Öne çıkan kartın görseli masaüstü/tablette 320–380 px yükseklikle sınırlıdır; ilk ekranı tek
  koleksiyon kaplamaz. Telefonda öne çıkan kart tam genişlik, sonraki kartlar ve tema bölümleri iki
  sütundur (yatay kaydırmalı şerit kaldırıldı).
- Izgaranın son satırında tek kalan kart tam genişliğe yayılmaz; standart kart boyunda kalır.
- Koyu temada ürün kolajı ortak açık "fotoğraf yüzeyi" üzerindedir (beyaz zeminli ürün fotoğrafları
  koyu kutularda kopuk görünmez). Yüzey değerleri karar 0347 ile `--media-mat` / `--media-mat-gap`
  belirteçlerine taşındı ve koyu temada yumuşatıldı.
- Sayfa açıklaması: "Stil, yaşam ve alışveriş ilhamı." (meta açıklaması değişmedi.)
- "Tüm koleksiyonlar" sekme satırında sayılı bağlantıdır; bağlantı ve `#trend-all` adresi bölümü açar.
- Geriye uyum: eski çapalar `#trend-moda` → Moda & Aksesuar, `#trend-guzellik` → Güzellik & Bakım,
  `#trend-now` / `#trend-seasonal` → Sezonluk, `#trend-ogrenci` → Öğrenci bölümüne yönlenir; hedef
  bölüm yoksa tüm koleksiyonlara. `#trend-featured`, `#trend-ev-yasam`, `#trend-all` aynen geçerlidir.
- Tekrar azaltma: ilk açık sekmede görünen koleksiyon temalarda tekrarlanmaz; bir koleksiyon en çok
  bir temada görünür (Öğrenci önce). Tüm koleksiyonlar listesi eksiksizdir.
- Klavye odağı: sekmede ince yuvarlak halka + hafif zemin; lime alt çizgi korunur.

## Revizyon 2

- İkincil kartlar `magazineLayout` satır planıyla dizilir: sayıya göre ikili (7+5 / 5+7) ve üçlü (4+4+4)
  satırlar; son satırda tek kart kalmaz, kart tekrarlanmaz, sahte kart eklenmez. İki koleksiyonlu
  sekmede büyük kart yerine dengeli ikili satır kullanılır. Telefon/tablette üçlü satırın ilki tam
  genişliktir.
- Kolaj fotoğraflarının iç payı %10 → %4; `object-fit: contain` korunur (kırpma ve orantısız büyütme yok).
