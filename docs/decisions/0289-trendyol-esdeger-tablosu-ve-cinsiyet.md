# 0289 — Trendyol kategorileri ↔ mevcut ManiCepte taksonomisi: esdeğer tablosu ve cinsiyet

**Tarih:** 12 Aralık 2026 · **Durum:** kabul edildi (kod ve veri dosyası); **eşleme satırlarının tamamı insan
onayı bekliyor, hiçbir üretim verisi yazılmadı, `classifier_scope` açılmadı.** Migration 0143 (yalnız ekleme).
**İlişkili:** 0153 (3.867 düğüm ve kimlik eşlemesi), 0154 (kapsam), 0286 (snapshot), 0288 (kimlikle kategori).

## Bağlam

0153 her Trendyol düğümünü kendi adıyla, kendi hiyerarşisinde bir ManiCepte düğümüne bağlar (3.862'si
oluşturulmuş, 5'i mevcut). Bu bir **kimlik eşlemesidir**; mevcut ManiCepte ağacıyla anlamsal denklik değildir.
30 ürünlük örnekte (V5 ile karşılaştırma) iki sorun görüldü: (1) örtüşen kökler (Giyim ≈ moda, Ev & Mobilya ≈
ev-yasam, …); (2) **Trendyol'un Elektronik altında tuttuğu Elektrikli Ev Aletleri ve Beyaz Eşya**, V5'te
`ev-yasam/ev-aletleri` altındadır: oluşturulmuş `elektronik/elektrikli-ev-aletleri/...` dalına kapsam açılsaydı
ürünler V5'in doğru dalından yanlış dala çekilirdi.

## Karar

1. **Üç bilgi ayrı kalır, hiçbiri kaybolmaz:** (a) kaynak kategori kimliği (`source_product_snapshot
   .category_external_id`, `external_category`), (b) ManiCepte kategorisi (`product.category_id`),
   (c) ayrıntılı ürün türü: Trendyol yaprağı snapshot'ta ve `product_classification.detail` izinde
   (`source_id_<kimlik>_m<sürüm>_<leaf|ancestor|equivalent>`) durur; ManiCepte düğümü daha genel olsa da
   yaprak ayrıntısı kalır.
2. **V5 ve kaynak kanıtı rakip değil tamamlayıcıdır.** İlişkiler `SourceIdIndex.relate` ile ayrılır:
   **aynı**, **V5 daha genel** (inceltme adayı), **V5 daha özel** (KAYBEDİLMEZ), **çelişkili** (ayrı dallar) ve
   **belirsiz** (eşdeğer belirsiz ya da onay bekliyor). Hiçbiri otomatik üstün sayılmaz; yazım hâlâ yalnız
   kategorisiz ürüne, mevcut değeri ezmeden yapılır (0288).
3. **Eşdeğer tablosu** `services/ingest/classify/data/trendyol_equivalence.tsv` (veri dosyası, `source_parent_map`
   kalıbı; migration ve yeni tablo yok): Trendyol düğümü → **mevcut** ManiCepte düğümü, `relation` (`same` |
   `broader` | `branch` | `ambiguous`) ve `state`: **`onayli`** (yazılabilir), **`oneri`** (İNSAN ONAYI GEREKİR,
   yazılmaz), **`inceleme`** (karar yok; üst düğümlere SIZMAZ). Alt düğüm en yakın atanın satırını kullanır.
   119 ikinci-seviye düğümün tamamı + 10 ayrıntı satırı kapsanır; hedefler entegrasyon öncesi 158 düğümdür
   (testle doğrulanır). **Yalnızca 0153'te zaten onaylı iki satır (`Telefon`, `Giyilebilir Teknoloji`) `onayli`dir;
   diğer her satır `oneri`/`inceleme`dir.** Sürüm başlığı `map_version=2` ve `MAP_VERSION` testle eşit tutulur.
4. **Branch sorunu:** Elektrikli Ev Aletleri ve Beyaz Eşya satırları `branch` ilişkisiyle `ev-yasam/ev-aletleri`
   (ve `kucuk-ev-aletleri`, `supurge`) hedefler; V5'in dalıyla aynıdır. Ek olarak **`classify scope set ... apply`
   Trendyol'da başka dala giden bir düğümde reddedilir** (`_refuse_branch_move`): önce eşdeğer tablosu
   onaylanıp dal eşlemeyle çözülür, kapsam açılarak değil.
5. **Cinsiyet (moda eşlemesi):** `product.gender` ve `product.webGender` HAM adlarıyla snapshot'a yazılır
   (`gender_id/label`, `web_gender_id/label`, migration 0143; mevcut/eski yüklemelerde NULL). Anlam yorumu
   sınıflandırmada (`audience`). **Gözlem (7 sayfa, 12 Aralık):** `gender.name` Kadın | Erkek | Unisex;
   cinsiyetsiz ürünlerde (telefon, laptop) **ad BOŞ ama kimlik yine 1** → kimlik tek başına güvenilmez, ad
   belirleyicidir. Kız/erkek çocuk ürününde `gender` Kadın/Erkek kalır, yaş grubu `webGender = Çocuk`'tur.
   Unisex ürünün `webGender`ı Kadın olabilir (vitrin bölümü) → `Çocuk` dışında kullanılmaz. Kural: `webGender=Çocuk`
   → çocuk; Kadın/Erkek/Unisex → ad; boş/yeni/tanımsız değer → **bilinmeyen** (güvenli). Unisex ve bilinmeyen için
   cinsiyet duyarlı satırlarda **karar verilmez** (`undecided`); yalnız cinsiyet-bağımsız satırlar (örn. Elbise)
   karar verir.
6. **Sürüm, köken, geri alma:** eşleme sürümü 2 (`m2`), kural sürümü 51 ve `detail` izi her yazımda; `parents-undo
   --by-source-id` yalnızca bu işin yazdığını geri alır. Rapor `--assume-proposed` ile "onaylanırsa" simülasyonu verir
   (yazmaz) ve **insan onayı bekleyen satırları etkiledikleri ürün sayısıyla** listeler.

## Doğrulama (30 kayıtlı snapshot; üretim yazımı yok)

- Aktarım: örnek koşunun 30 kaydının tamamı otomatik aktarımla `offer`'a işlendi ve 30 ürün oldu; hepsi V5 ile kategorili. V5'in yerelde yeniden
  hesaplanması üretimdeki kayıtlı V5 ile 30/30 aynı (14 katalog + 16 yeni ürün).
- **Onaylanırsa:** 29 ürün V5 ile **aynı**, 1 ürün (unisex tişört) **belirsiz/karar yok**; çelişki ve "V5 daha özel
  kaybı" sıfır. **Bugünkü durum:** 25 ürün `oneri` (yazılmaz, V5 ile aynı), 4 telefon yalnız mevcut `Telefon` atasına
  (V5'ten daha genel, yazılırsa V5 daha özel kalır), 1 belirsiz.
- **ÖNEMLİ SINIR:** tablo bu 30 üründeki V5 ayrıntı düzeyine bakılarak yazıldı; "29/30 aynı" **bağımsız doğrulama
  değil, geliştirme kümesi/regresyon kilididir.** Bağımsız doğrulama için tablonun yazımından bağımsız yeni örneklem
  gerekir (özellikle moda, kozmetik, mobilya, çocuk).

## Kesinleşmeyen eşlemeler: insan onayına sunulur

Satırların tamamı `oneri`/`inceleme`dir. Onay önceliği (etkiledikleri ürünlere göre rapor `--assume-proposed` ile):
1. **Dal değiştiren (`branch`):** Elektrikli Ev Aletleri, Beyaz Eşya, Kişisel Bakım Aletleri, Süpermarket → Ev Bakım/Sağlık/Anne Bebek Bakım,
   Bahçe/Elektrikli El Aletleri. Onay, "Trendyol'da başka kökte ama ManiCepte'de şu dal" kararıdır.
2. **Belirsiz (`ambiguous`):** İçecek Hazırlama → `mutfak/kahve-ekipmanlari` (kapsam farkı), Gözlük, Banyo Yapı Malzemeleri, Alt/Üst/Dış/İç Giyim
   (cinsiyet gerekir).
3. **`inceleme` (karar yok):** Dijital Kod, Elektronik Aksesuarlar, Hoparlör & Projeksiyon (ses/tv ikiye bölünür), Altın, Gavroş, 15 özel giyim
   dalı (Abiye, Gelinlik, Takım, Hamile, Tesettür, Büyük Beden, Fantezi…), Tütün, Oyun Grupları, Sanatsal/Boyalar, Otomobil, Karavan,
   Süpermarket Ev Tüketim, Spor & Outdoor alt dalları, Ek Hizmetler.
4. **Doğrudan `same`/`broader` öneriler** (Bilgisayar, Telefon alt dalları, Kozmetik, Mobilya, Ayakkabı, Çanta, Kitap, Kırtasiye…): onay hızlıdır;
   yine de bağımsız örneklemle doğrulanmalıdır.
Bir satırı onaylamak = dosyada `state`'i `onayli`ye çevirmek (PR/inceleme). Karar kaydı Git geçmişidir.

## Kapsam dışı / yapılmadı

- Kategori geri doldurma, `classifier_scope` etkinleştirme, üretim kategori güncellemesi, yeni ağaç ya da bağımsız
  sınıflandırıcı, marka normalizasyonu, özellik sözlüğü, açıklama işleme, embedding.
- Mevcut kategorili ürünlerin kimlikle inceltilmesi (rapor `v5_broader` ile adayları gösterir; yazım ayrı karar).
- Çıkarıcıya `gender` eklendi; üretimdeki mevcut 30 snapshot'ın `gender` kolonları NULL'dur (yeni toplamada dolar;
  yeni koşu bu iş için başlatılmadı).

## Reddedilen

- Trendyol kategorisini V5 üzerine yazmak ya da tersi (rakip kanıt sayılmadı).
- Oluşturulmuş `elektronik/elektrikli-ev-aletleri` dalına kapsam açmak (V5'in doğru dalından çeker).
- `gender.id`'ye güvenmek (cinsiyetsiz ürünlerde de 1).
- Eşdeğerleri `external_category_map`'i güncelleyerek yapmak (kimlik eşlemesi ve oluşturulmuş düğümleri bozar; veri dosyası
  geri alınabilir ve incelenebilir).

## Güncelleme (12 Aralık 2026): insan onayı

Sahip, `same`, `broader` ve `branch` ilişkili 87 `oneri` satırını onayladı; bunlar `onayli` oldu
(toplam 89). 8 `oneri/ambiguous` ve 32 `inceleme/ambiguous` satırı insan kararında kalır; belirsiz
satır hiçbir zaman yazılabilir olmaz. Bu değişiklik yalnızca tabloyu açar: kategori yazımı hâlâ
`parents-apply --by-source-id` ile ayrı, açık bir adımdır; bu PR üretimde kategori yazmaz.

## Güncelleme 2 (12 Aralık 2026): kalan belirsiz satırlar

Sahip, önerilen hedefleri onayladı. Giyim satırları (Alt/Üst/Dış/İç/Plaj) `same` + `onayli`: cinsiyeti
belli ürün yazılır, unisex/bilinmeyen için hedef yok olduğundan karar verilmez. "İçecek Hazırlama" →
`ev-yasam/mutfak` (`broader`; V5'in daha özel kahve-ekipmanlari kategorisi kaybedilmez). "Gözlük" →
`moda/aksesuar` (`broader`; optik gözlük de var). "Banyo Yapı Malzemeleri" `inceleme`ye alındı (banyo
ile yapı market arasında). Bu PR üretimde kategori yazmaz.
