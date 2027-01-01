# 0412: Kesin yanlış ürün türü sonuç listesini doldurmaz; atlanan araştırma başarısızlık değildir

Durum: kabul. Karar 0322'nin ("ELENMEZ, ana ürünlerin altına iner") harici ürün uyumu kısmını değiştirir; katalog
yolundaki `soft_penalty` ilkesi aynen kalır.

## Gözlem

1 Ocak 2027 canlı sohbet testi ("Tyler Durden kombini" → "Gözlükten başlayalım" → "Direkt bak bul gözlüğü"): harici
sonuç listesinde gözlük kılıfı ("...Glasses Case...Storage Box...") 5. sırada gösterildi. Sebep iki katmanlıydı:

1. Kural setinde gözlük türü yoktu; "gözlük kutusu/zinciri/bezi" gibi Türkçe bakım ve taşıma ürünleri hiçbir sınıfa
   bağlı değildi (yalnız İngilizce "case" çok dilli parça ayrımına takılıyordu).
2. `fitLiveProducts` aksesuar/parça/tema olarak tanınan ürünü yalnız `demoted` yapıp listeye alıyordu. Listede yeterli ana
   ürün yoksa bu ürünler listeyi dolduruyordu.

Ayrıca araştırma koşusu `skipped` (gerek yok / sorgu çıkmadı) olduğu hâlde web, aynı durumu "Araştırmayı
tamamlayamadım" diye başarısızlık gibi gösteriyordu; mobil aynı durumda sessizdi.

## Karar

- **Kural verisi (kategori-bağımsız mekanizma):** yerleşik sete `eyewear` türü ve yalnız o türe bağlı
  `eyewear_accessory` sınıfı (kutu, kese, temizleme bezi, zincir, burun pedi...) eklenir; `case` sınıfı türe bağlanır.
  Karakter, film ya da kombine özel kural yoktur.
- **Kesin yanlış tür listeyi doldurmaz:** ana ürün sorgusunda `accessory_or_part`, `theme_word` ve `rule_demoted`
  nedenli ürünler `rejected` olur (nedenleriyle birlikte `rejected` listesinde ve `stats.wrongTypeDropped` sayacında
  kalır). Hiç uygun ürün yoksa sonuç boştur; mevcut boş durum ("uygun ürün bulamadım") gösterilir.
- **Aksesuar sorgusu bozulmaz:** sorgu düzeyindeki `accessoryQuery` işaretliyse (kural motoru istenen sınıfı biliyor ya da
  sorgu kendisi parça adı taşıyor: "gözlük kılıfı", "kulaklık yedek ped") hiçbir ürün bu nedenle çıkarılmaz.
- **Araştırma durumu:** `skipped` başarısızlık değildir. Karar `standaloneResearchNote` (core, saf) ile verilir; web ve
  mobil aynısını kullanır: gizlilik süzgeci durdurduysa düzeltme notu, gerçek başarısızlıkta "tamamlayamadım", atlanan
  koşuda not yoktur.

## Reddedilenler

- Tüm aksesuarı her koşulda gizlemek: aksesuar sorgusu bozulurdu. Çözüm sorgu düzeyindeki kipe bağlandı.
- `PARTS` sözlüğüne genel "kutu/kutusu" eklemek: "çikolata hediye kutusu" gibi ana ürünleri yanlış eler. Bunun yerine
  yalnız gözlük türünde uygulanan tür-bağlı sınıf kullanıldı.
- Gözlük için ayrı yama ya da karakter/kombin anahtar kelimesi: CLAUDE.md "kategoriye özel çözüm yok".

## Etkiler ve sınırlar

- Üretimde DB'de yayımlanmış bir kural sürümü etkinse yerleşik set yalnız yedektir; yeni tür ve sınıf için yönetim
  panelinde "yerleşik seti taslağa al" ve yayın gerekir. Yayın olmadan canlı (harici) yoldaki `accessory_or_part`
  çıkarması çalışır, Türkçe kutu/bez/zincir ayrımı çalışmaz.
- `docs/eval-data/rule-head-parity.json` yerleşik set değiştiği için yeniden üretildi (Python ürün rolü işiyle eşdeğerlik).
- Bağımsız ölçüm: katalog tarafı `bench:search` (`short-gozluk`, artık `regression`) yerel katalog boş olduğu için bu
  çalışmada koşturulamadı; birim ve kalibrasyon testleri geçti. Gerçek sohbet kabulü dağıtımdan sonra yapılır.
