# 0363 — Koleksiyon kürasyonunda tam kelime eşleşmesi ve ürün türü kapısı

## Karar

`services/ingest/curate` iki kurala dayanır (0077/0258'in kural tabanlı, modelsiz işi aynen kalır):

1. **Tam kelime eşleşmesi.** Bir terim yalnızca kendisiyle ve Türkçe çekim ekleriyle (çoğul, iyelik, hal,
   ünsüz yumuşaması) eşleşir. Türetme ekleri (-li, -lik) eşleşmez. Bilinçli gövde eşleşmesi terimde `*`
   ile yazılır (`hyaluron*`). Dışlama terimleri bilerek geniş kalır (kelime başı).
2. **Tür ve alt kategori birlikte.** Her profil `Slot` listesi taşır: başlıkta ürün türü ifadesi ve izinli
   alt kategori. `core` yalnızca ek tema sinyalidir. Kategorisi kaba (ata) olan ürün kabul edilir;
   kategorisiz ürün yalnızca belirsiz olmayan tür ifadeleri için (`uncategorized`) kabul edilir.

Uygun ürün yetersizse koleksiyon kısa kalır; 4'ün altında görünmez. Gevşetme yoktur.

## Gerekçe

Yayındaki koleksiyonlarda "polar" polarize gözlüğü, "havlu" havlupan radyatörü, "su geçirmez" çadırı,
"mayo" bebek bezini getiriyordu. Başlıkta kelime geçmesi ürünün o koleksiyona ait olduğunu göstermez.

## Bilinen sınırlar

- Yanlış sınıflanmış ürün (örn. "Bisiklet Yaka" elbise `spor-outdoor/bisiklet` altında) elenir.
- Tür sözlüğünde olmayan yeni bir ürün adı elenir; sözlüğe eklenir ve regresyon testi yazılır.
- Koleksiyonlar arası tekrar ve tür kotası bu kararın kapsamında değildir.

## Reddedilen alternatifler

- Yalnızca yasak kelime listesini büyütmek: her yeni ürün yeni istisna ister.
- Yalnızca kategoriye güvenmek: kategori kaba, eksik ve yer yer yanlıştır.
- Ürün başına model ile sınıflandırma: bu aşamada yapay zekâ entegrasyonu yok.

## Ek: ikinci tur (2026-12-30)

- **Amaca göre dışlama.** Yedek parça, tamir kiti, bağlantı aksesuarı ve güzellik aletleri dışlanır.
  "Su geçirmez" tek başına dışlama değildir. "Gözenekleri tıkamayan" gibi olumsuz ifade tema sayılmaz.
- **Davet.** Nişan ve Davet, başlıkta davet işareti ister (abiye, gece, kokteyl, saten, payet, tül,
  simli, taşlı ya da "davet").
- **Tür sınırı.** Çok türlü koleksiyonlarda `Profile.limits` tür başına üst sınır koyar; liste `floor`
  altında kalırsa uygun ürünlerle tamamlanır. Tek türlü koleksiyonlarda sınır yoktur.
- **Kategorisiz ürün.** `classify.decide` yalnız veto eder (çelişki, parça başlığı, uyumsuz kategori).
  Kabul için başlıkta kesin tür ifadesi ya da yuvanın `uncategorized` izni gerekir.
  Reddedilen: sınıflandırıcıyı tek kabul ölçütü yapmak (ölçümde 7.925 kategorisiz ürünün 1.198'ine
  kategori verdi; tişört, jean, kahve makinesinde hiç vermedi, bazılarında yanlış verdi).
- **Aynı ürün, ayrı kayıt.** Başlığa yazılmış marka atılınca kelimeler birebir aynıysa (markalardan biri
  boş ya da eşit) listede bir kez gösterilir. Aynı hattan en çok iki makyaj tonu. Katalog birleştirme
  altyapısı değişmez.
- **Koleksiyonlar arası tekrar.** Yasak yok; önceki koleksiyonlarda seçilen ürün sıralamada geriye
  düşer. Kalıcı koleksiyonlar önce seçer; `--slug` ile tek koşuda ceza yoktur.

## Ek: üçüncü tur (2026-12-30)

- **Ev dekoru.** Malzeme ifadesi artık kabul koşulu değil, sıralama avantajı. Kabulü ürün türü ve alt
  kategori belirler; sıradan tüketim ürünleri ve aksesuarlar ayrıca dışlanır. Avize en çok 4.
- **Ayrılan yer (`Profile.reserve`).** Her tür grubundan önce az sayıda ürün seçilir; kalabalık tür
  mağaza kotasını tek başına tüketemez. Yalnız Kahve Köşesi ve ev dekorunda açık.
- **Sahile Giderken** yalnız plaj parçaları alır; şehir giyimi ve topuklu ayakkabı açığı kapatmaz.
- **Hafta Sonu Kaçamağı** çantaya ek olarak rahat giyim, spor ayakkabı ve güneş gözlüğü alır; çanta en
  çok 8 (yeterli başka ürün yoksa esner).
