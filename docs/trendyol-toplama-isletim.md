# Trendyol toplama: işletim kuralları ve öğrenilen hatalar

Karar 0118 (yönetici tarayıcısında okuma) ve 0221 (zamanlanmış koşu) kapsamındaki Trendyol
toplayıcısının nasıl çalıştırılacağı. 29 Kasım 2026'da bilgisayar kategorisi toplanırken
yaşanan her takılma ve kalıcı önlemi aşağıdadır. Yeni bir takılma yaşanınca bu dosyaya eklenir.

## Ön koşul kontrolü (her oturumda, koşu başlatmadan önce)

1. **Eklenti `main`'den derlenmiş olmalı.** `apps/trendyol-collector-extension` içinde
   `pnpm build`, `chrome://extensions` → "Paketlenmemiş öğe yükle" → `dist` klasörü. Eski bir
   daldan ya da worktree'den derlenen kopya prod sayfasıyla uyumsuz olabilir.
2. **Yönetim sayfasında `Eklenti: bağlı (<sürüm>)` görünmeli** ve sürüm `manifest.json` ile aynı
   olmalı. Farklıysa Chrome eski kopyayı tutuyordur: kartta ↻ yenile, olmazsa kaldır + yeniden yükle.
3. **Site erişimi "Tüm sitelerde"** (Ayrıntılar → Site erişimi). "Tıklandığında" ise relay
   enjekte olmaz, sayfa "bulunamadı" der.
4. **Geliştirici kaydı/ücret gerekmez.** Chrome Web Mağazası "Geliştirici Kontrol Paneli" yayın
   içindir; paketlenmemiş yükleme `chrome://extensions` sayfasındandır.

## Koşu algoritması

1. Koşu başlatmadan önce açık toplanabilir Trendyol sekmesi bırakma (0.3.0'dan itibaren eklenti
   silahlanma anındaki açık sekmeyi okumaz; yine de temiz başla).
2. Adres listesine yalnız **kategori/marka liste yolları** yaz: tek parça `-x-` yolu
   (`/hp-laptop-x-b101849-c103108`). Sayfalama `?pi=2` ile.
3. Listeyi koşudan **önce** doğrula (koşu kapalıyken gezinmek kotadan yemez): yönlendirme
   olmamalı (`/sr/...`'a yönlenen marka+kategori yolları elenir) ve sayfada ürün olmalı.
4. Sayfaları tek sekmede sırayla aç; her 3–5 sayfada panelde `Durdu:` satırı var mı bak.
5. Koşuyu **"Koşuyu tamamla"** ile kapat: liste sayfası kayıtları tamponda bekler, kapanışta
   gönderilir ("Liste kayıtları: N yeni"). İptal edilen koşunun tamponu gönderilmez.

## Takılmalar ve önlemler (29 Kasım 2026)

| # | Belirti | Neden | Önlem |
| --- | --- | --- | --- |
| 1 | `Eklenti: bulunamadı` (eklenti yüklü) | Relay `hello`'yu `document_idle`'da tek kez gönderiyordu; sayfa React dinleyicisini hydration'dan sonra kuruyordu | #407: hello 0/0,5/1,5/3/6 sn tekrarlanır (0.2.1) |
| 2 | Bağlı ama sürüm 0.1.0 | Eklenti kullanıcının 71 commit geride kalan dalından derlenmişti; Chrome yenilemede eski kopyayı tuttu | Ön koşul 1–2: hep `main`'den derle, sürümü panelde doğrula |
| 3 | `bulunamadı` (doğru sürüm) | Site erişimi "Tıklandığında" | Ön koşul 3 |
| 4 | Geliştirici kaydı/ücret uyarısı | Web Mağazası Geliştirici Paneli açılmıştı | Ön koşul 4 |
| 5 | "Sıradakini aç" sekme açmıyor (otomasyonla) | `window.open` gerçek kullanıcı tıklaması ister; programatik tıklamada açılır pencere engellenir | Otomasyonda sayfaları doğrudan sekmede aç; elle kullanımda düğme çalışır |
| 6 | Koşu anında `Durdu: beklenen sayfa yapısı yok` | Silahlanınca zaten açık sekme okunuyordu (vitrin sayfası `/bilgisayar-x-c108656`, ya da kaydırılmış sayfa) | 0.3.0: yalnız silahlandıktan sonra yüklenen sayfa okunur; algoritma 1 |
| 7 | Geçerli marka sayfasında `Durdu: beklenen sayfa yapısı yok` | **Kök neden.** Trendyol `window["__single-search-result__PROPS"]` betiğini yüklemeden sonra DOM'dan siliyor; `document_idle`'da okuma çoğu zaman geç kalıyor | 0.3.0: capture `document_start`'ta; eklenen satır içi betik öğeleri tutulur (silinen öğe metnini korur) |
| 8 | Arama sayfası (`/sr?q=`) koşuyu durdurdu | #7 ile aynı zamanlama; ayrıca tüm aramalar aynı `/sr` anahtarına düşer ve kuyrukta birbirini ezer | Arama yerine marka×kategori `-x-` yolları kullan |
| 9 | Liste sayfası "0 yeni" | Hata değil: liste kayıtları tamponda, koşu kapanınca gönderilir | Algoritma 5 |
| 10 | 24 sayfa açıldı, 23 "Parti" görüldü | Son sayfanın yakalaması panele ulaşmadan koşu kapatıldı | Kapatmadan önce `Parti` sayısı açılan sayfa sayısına eşit olmalı; değilse birkaç saniye bekle |
| 11 | `?pi=2/3` sayfası kuyrukta öncekini ezebilir | Eklenti adresi sorgusuz kaydeder; aynı listenin sayfaları aynı anahtara düşer | Sayfalar arasında ≥3 sn bekle ve `Parti` = açılan sayfa sayısını doğrula |
| 12 | Az ürünlü listede 2./3. sayfa boş | Liste 1 sayfadan kısa (Apple all-in-one: 33 ürün) | Sayfalı adresleri koşudan önce doğrula; boş sayfayı listeye alma (koşuyu durdurur) |
| 13 | Panelde bir menüden/form kaydından sonra `Eklenti: bulunamadı` (tam yenileme gerekir) | Eklenti `hello`'yu yalnız tam sayfa yüklemesinde gönderir; yumuşak gezinmede sayfa yeniden kurulur ama içerik betiği çalışmaz | 0.3.1: sayfa kurulunca `ping` yollar, eklenti `hello` ile cevaplar. Eklenti güncellenmeden: sayfayı tam yenile |
| 14 | Sayfalar okunuyor, `Durdu:` yok, koşu `completed` ama **0 ürün** (30 Aralık 2026) | Liste kartı biçimi değişti: `title`/`media`/`price.sanitizedPrice`; her kart sessizce eleniyordu | Ayrıştırıcı iki biçimi de okur (eklenti yeniden derlenip yenilenmeli). Koşu kapanınca `Benzersiz ürün` sayısını doğrula |

Harcanan kota: koşu #7–#10 (4 hak). Kaydedilen: koşu #8, genel laptop listesi, 36 ürün.

**0.3.0 ile koşu #11:** 24 sayfa (laptop 9 marka, oyuncu 7, masaüstü 5, mini/all-in-one 3), hiçbir
sayfa koşuyu durdurmadı; 23 sayfa okundu, **735 benzersiz ürün** (1 koşu hakkı).

## Doğrulanmış adresler (bilgisayar)

Marka kimlikleri: Apple b101470, HP b101849, Lenovo b102323, Asus b101606, Acer b102324,
Dell b104964, MSI b107655, Monster b105536, Casper b103502. Kategoriler: laptop c103108,
oyuncu dizüstü c106084, masaüstü c103670, mini masaüstü c151416, all-in-one c109735.
`apple-masaustu-bilgisayar-x-b101470-c103670` `/sr/...`'a yönlenir: kullanma (iMac için
`apple-all-in-one-monitor-pc-x-b101470-c109735`).

**Koşu #12 (2. ve 3. sayfalar):** 47 sayfa (23 liste × `pi=2,3` + Apple all-in-one 1. sayfa), 47/47 okundu, durma yok, **1.528 yeni benzersiz ürün**, 0 tekrar. Panelde "24 liste sayfası" görünür: sunucu liste birimini yola göre sayar, `pi` sayfaları aynı birimdir; ürünlerin hepsi yazılır.

## Gözetimsiz (zamanlanmış) toplama — karar 0229

Claude ya da başka bir otomasyon gerekmez: yönetim sayfasında **Zamanlama şablonları** (`#sablonlar`) tanımlanır; `CATALOG_AUTO_COLLECT_ENABLED=true` iken, toplama sayfası açık ve görünür bir Chrome sekmesinde durduğu sürece zamanlayıcı etkin şablonları sırayla (en uzun süredir çalışmayan önce) toplayıcı eklentiye açtırır. Şablonda yalnız `-x-` liste ve ürün adresleri bulunur (arama `/sr` reddedilir); "Liste başına sayfa" 1–10, sayfa numarası yazılmamış listeler `?pi=2…N` ile genişler. Kota ve istek bütçesi kaynak politikasından gelir.

**Tek toplama merkezi (karar 0230):** Hepsiburada ve Trendyol artık aynı sayfadadır (kaynak sekmeleri; şablon bölümü `#sablonlar-<kaynak>`). Ortak zamanlayıcı her yoklamada sırası gelen kaynağı (vadesi gelmiş, son koşusu en eski) seçer; aynı anda tek zamanlanmış koşu açılır. Hepsiburada şablonu arama sorgusu listesidir (satır başına bir sorgu; "Sorgu başına sayfa" 1–10). Eklenti **0.4.0+** kök yola (`/yonetim/katalog/toplama`) da bağlanır; otomatik toplama sekmesi kök yolda açık bırakılabilir. 0.3.x yalnız `/yonetim/katalog/toplama/trendyol` yoluna bağlanır: eski eklentiyle sekme bu yolda açık kalmalıdır (aynı sayfa, Hepsiburada da orada çalışır).

## Zengin ürün bilgisi ve açıklama (karar 0286, eklenti 0.9.0)

Ürün sayfası koşusunda eklenti ayrıca izinli zengin bilgiyi (kategori kimlik zinciri, marka kimlikleri, özellik
satırları, varyantlar, satıcı açıklaması) okur; sunucu bunu `source_product_snapshot` tablosuna yazar. Açıklama
için eklenti yöneticinin açık sayfasında "Ürün Açıklaması" sekmesine tek kez tıklar. Koşu sonrası kontrol:
`source_product_snapshot` doluluğu (`category_id_path`, `description_text`, `consistency_flags`).

## Zamanlanmış toplama bu sekmede varsayılan kapalı (karar 0288)

`CATALOG_AUTO_COLLECT_ENABLED` sunucuda açık olsa bile yönetim sayfası zamanlanmış koşuyu kendiliğinden başlatmaz:
yönetici "Zamanlanmış toplamayı bu sekmede başlat" düğmesine basmalıdır (sayfa yenilenince yeniden kapanır). Elle
koşu ya da test yaparken sayfayı açık bırakmak toplu zamanlanmış koşu başlatamaz.

## Doğrulanmış kimlikle kategori (karar 0288)

`python -m classify parents-report --by-source-id` (salt okunur) kimlikle yazılabilecek ürün sayısını ve kategorili
üründe kanıt uyumunu gösterir; yazım `parents --by-source-id --confirm --merchant trendyol` ile, yalnız kategorisiz
ürüne, onaylı ve elle yapılır. Geri alma: `parents-undo --by-source-id --confirm`.

## Esdeger tablosu ve cinsiyet (karar 0289, migration 0143)

Zengin snapshot'a `product.gender` / `webGender` HAM adlari eklendi (eski satirlarda NULL). Trendyol kategorileri mevcut
ManiCepte dugumlerine `services/ingest/classify/data/trendyol_equivalence.tsv` ile esdegerlenir; satirlar INSAN ONAYI
bekler (`oneri`/`inceleme`), yalniz `onayli` satir yazilir. Onay listesi ve simulasyon:
`python -m classify parents-report --by-source-id --assume-proposed` (salt okunur). Baska dala giden dugumde
(`Elektrikli Ev Aletleri`, `Beyaz Esya`) `classify scope set ... apply` reddedilir.
