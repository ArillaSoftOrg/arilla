# 0285: Kütüphane paneli = tek görünüm araştırma geçmişi

Durum: kabul. Karar 0217 (ürün vitrini) ve 0284'ün (Sohbetler/Ürünler sekmeleri) panel kısmını değiştirir.

## Karar

- Panelde sekme yok. Açılınca doğrudan kullanıcının araştırma (sohbet) geçmişi listelenir. "Tümünü
  temizle", kapatma çarpısı ve satır silme çarpıları kalktı; kapanış düğmeye tekrar tıklama, dışarı
  tıklama ve Escape ile. Ürün vitrini altyapısı (`library_item`, `/api/kutuphane`, server action'lar)
  ve kullanıcı verisi silinmedi; yalnızca panelden çıkarıldı.
- Üç bağımsız grid satırı: kategori şeridi, kayan liste, alt kontrol (arama simgesi + `1 / N`).
  Yalnız liste kayar (`grid-template-rows: auto minmax(0,1fr) auto`, `.body` kırpar); hover zemini
  `.link` içinde, 6 px iç boşlukla listenin sınırında kalır.
- **Temsilî görsel (yeni sütun/migration YOK):** sohbete eklenmiş ilk fotoğraf (`chat_attachment`,
  yalnız sahibe servis edilen `/sohbet/gorsel/<id>`); yoksa son `ready` sonuç anlık görüntüsünün
  (`chat_turn_result.items`) ilk 5 kartından, yayında ve görseli olan ilk ürünün
  `primary_image_url`i; hiçbiri yoksa nötr yer tutucu.
- **Kategori:** aynı 5 kartın `category.path` kökünün çoğunluğu (Moda, Elektronik, Mobilya = `ev-yasam/mobilya`,
  Parfüm = yolda `parfum`, Ev ve Yaşam = kalan `ev-yasam`); kart yoksa `conversation.current_search_intent.category`
  slug/yolu; belirlenemezse `diger`. Süzgeç sunucuda tüm geçmiş üzerindedir (sayfa değil).
- **Maliyet:** tek SQL (LATERAL), sayfa başına N+1 yok, model çağrısı yok. Sayfalama OFFSET +
  `count(*) OVER ()` (kullanıcı başına geçmiş 90 gün saklamayla sınırlı). 2.080 sohbette ~50 ms (yerel).
- Başlık `conversation.title` (ilk mesajın ilk 80 karakteri); ürün adı gösterilmez.

## Gerekçe

Sekmeler ve silme eylemleri istenen sade tasarıma uymuyordu; görsel/kategori için yeni sütun yerine
var olan sonuç anlık görüntüleri okunur, böylece eski sohbetler de (sonuç kaydı varsa) çalışır.

## Reddedilen

- `conversation`a `category`/`thumbnail_url` sütunu + geri doldurma: sonuçlar yeniden hesaplanamaz
  (canlı aramadır), eski satırlar boş kalır; okuma anında türetmek yeterince ucuz.
- İstemci tarafı kategori süzme: yalnız yüklenen sayfayı kapsardı.
- Önbellek tablosu: ölçülen maliyet (≈50 ms) buna değmiyor; veri büyürse ayrıca ele alınır.

## Bilinen sınır

Sonuç anlık görüntüsü olmayan (CHAT_TURN_V3 öncesi) sohbetler görselsiz kalır ve kategori için yalnız
niyet slug'ına düşer, yoksa `Diğer`.

## Güncelleme: dinamik kategori şeridi (12 Ara)

- Şerit sabit liste değil: `Tümü` her zaman ilk; kalanlar yalnız kullanıcının geçmişinde en az bir sohbeti olan
  kategoriler, sabit sırada (Moda, Elektronik, Mobilya, Parfüm, Ev ve Yaşam, Diğer). `Diğer` yalnız o gruba
  düşen sohbet varsa görünür.
- Görünürlük arama, kategori ve sayfadan bağımsız, tüm geçmişten hesaplanır: aynı `derived` CTE'sinden
  `array_agg(DISTINCT grp)` (ek sorgu ve N+1 yok, model çağrısı yok). Yeni araştırma sonraki açılışta
  (menü her açılışta veri çeker) kategoriyi görünür kılar. Seçili kategori kaybolursa Tümü'ne dönülür.
- Arayüz: taşan şeritte kenar gradyanı (yalnız kaydırılabilen yönde), seçili kategori şeridi ortalar,
  tarayıcı `title` ipucu kaldırıldı; yalnız kesilmiş başlıkta panel içi, token'lı ipucu (başlık zaten DOM'da).
  Önizleme kapsayıcısı tek açık gri (`--surface-hover`), 9 px radius. Göreli tarih: "dün" kalır, 2 gün ve
  ötesi "2 gün önce" ("evvelsi gün" yok).
