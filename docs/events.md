# Analitik olayları

Olay isimleri burada tanımlanır. Tanımsız olay gönderilmez; aksi halde her
ekranda farklı isim üretilir ve altı ay sonra veri işe yaramaz hale gelir.

## İsimlendirme

`nesne_fiil`, küçük harf, alt çizgi, geçmiş zaman yok.
Doğru: `search_submitted`. Yanlış: `SearchSubmitted`, `user_searched`, `search`.

Her olay şu ortak alanları taşır: `session_id`, `user_id` (varsa), `channel`
(`web` | `mcp` | `extension`), `ts`.

## Olay sınıfları ve rıza

`docs/decisions/0049` §4. Bu dosyadaki her olay aşağıdaki iki sınıftan
birindedir. Sınıf olay tanımıyla birlikte sabittir, çağıran kod
değiştiremez.

| Sınıf | Nereye yazılır | Rıza | Olaylar |
| --- | --- | --- | --- |
| **Hizmet / güvenlik** | `auth_event` ve domain tabloları | gerekmez | `login_completed`, `logout_completed`, `session_revoked`, `consent_changed` |
| **Davranışsal analitik** | `user_activity_event` (tek core kapısı `recordActivity`, 0049 §7) | **analitik rızası** | `search_submitted`, `product_viewed`, `merchant_exit` |

Bu tablodaki sınıfların kuralları:

- Hizmet olayları rıza durumundan bağımsızdır, geri almada silinmez.
- Analitik olayları yalnızca girişli kullanıcı için ve analitik rızası
  açıkken yazılır. Rıza yoksa ya da bilinmiyorsa hiçbir şey yazılmaz:
  sayaç artmaz, anonim yedek kayıt tutulmaz.
- Analitik rızası geri alınınca kullanıcının analitik olayları silinir.
- Analitik olayları 180 gün saklanır; `query_norm` 90 günde silinir.
- Tekrar bastırma: aynı normalize sorgu 10 dakika, aynı ürün 30 dakika
  içinde ikinci kez yazılmaz. Her mağaza çıkışı ayrı bir olaydır.
- `item_saved`/`item_unsaved` ve `alternative_clicked` tanımlıdır ama
  **yazılmaz** (0049 §4): kaydetme durumu `saved_item`'dadır; alternatif
  listesi ayrı bir çıkış üretmez.
- Yukarıdaki tabloda olmayan olaylar (arama ayrıntıları, creator, keşfet,
  alarm) bugün **hiçbir yere yazılmaz**. Yazılacakları zaman önce buraya
  sınıfları eklenir.

`search_query_day` (0052, 0054) bir olay **değildir**: (gün, normalize sorgu)
başına kimliksiz sayaçtır, rızaya bağlı değildir, bu dosyaya olay olarak
eklenmez.

Domain tabloları olayların kaynağıdır, olay tablosu onları kopyalamaz:

- `click`: mağaza çıkışı (attribution). Yazılırken: `product_id` teklifin kendi
  ürününden gelir (adres satırından değil); `result_position` yalnızca liste
  yüzeylerinde (`search`, `collection`, `compare`) ve 1–500 tamsayı ise yazılır;
  `source_similarity_kind` adres satırından alınmaz (doğrulanamaz), yazan bir
  yüzey çıkana kadar boş kalır. Önyükleme (`Sec-Purpose: prefetch`), `HEAD` ve bot
  istekleri `/git` üzerinde 204 alır: `click` yok, yönlendirme yok. Aynı oturum+teklif
  için 5 sn içindeki tekrar yeni satır üretmez (ve ikinci `merchant_exit` yazmaz).
- `saved_item`: favori durumu.
- `ai_search_charge`: fotoğraf ve link araması.
- `product_view`: kullanıcıya gösterilen gezinme geçmişi; kendi rızası
  `browsing_history`'dir.

`session_started` ayrı bir olay değildir: oturum yalnızca girişte açılır,
yani `login_completed` ile aynı şeydir.

## GA4 (tarayıcı, karar 0087)

GA4'e gönderilen **tek** olay `page_view`'dır (`GA4_ALLOWED_EVENTS`).
Yalnızca `GA4_MEASUREMENT_ID` tanımlı ve ziyaretçi analitik çerez rızası
vermişse, girişli ya da anonim fark etmeksizin gönderilir; yukarıdaki
`user_activity_event` sınıfından ayrıdır ve onun yerine geçmez.

| Olay | Alanlar | Not |
| --- | --- | --- |
| `page_view` | `page_location` (köken + arındırılmış yol + yalnızca güvenli `utm_*`), `page_title` (= arındırılmış yol), `page_referrer` (dış: yalnızca köken) | `send_page_view: false`; rota değişiminde elle. `/yonetim`, `/api`, `/giris/*`, `/abonelik-iptali` gönderilmez |

Arama metni, sorgu parametreleri, token, sohbet/oturum kimliği, e-posta ve
telefon hiçbir alanda gönderilmez (`ga4-measurement.ts`, testli). GA4
mülkündeki "gelişmiş ölçüm" kapalı tutulur (`docs/ops.md`). Yeni bir GA4
olayı eklemek için önce bu tablo ve izin listesi güncellenir.

## Reklam etiketleri (tarayıcı, karar 0337)

Yalnızca pazarlama rızasıyla; parametre taşımaz.

| Olay | Hedef | Tetikleyen |
| --- | --- | --- |
| `PageView` | Meta Pixel | serbest metin taşımayan adreste sayfa açılışı |
| `Lead` | Meta Pixel | `/git/…` mağaza çıkışı tıklaması |
| `conversion` | Google Ads | `/git/…` mağaza çıkışı tıklaması |

## GTM / dataLayer (tarayıcı, karar 0219)

Tek giriş `apps/web/app/lib/track-event.ts` `trackEvent(ad, parametreler)`; süzgeç ve
sözlük `@arilla/core/gtm`. Her push 9 anahtarın HEPSİNİ taşır (kullanılmayan `null`):
`search_term, item_id, item_name, item_category, store_name, method, category_name,
interaction_type, compared_count`. GTM veri katmanı değer taşıdığı için sıfırlama zorunludur.

| Olay | Parametreler | Tetikleyen |
| --- | --- | --- |
| `search` | yok (arama metni gönderilmez, karar 0339) | yapay zekâsız sonuç sayfası (misafir araması dahil), sorgu başına bir kez (`search-signal.tsx`); sohbet başlatma bu olayı üretmez |
| `ai_chat_start` | `interaction_type` (`home_composer`, `home_image`, `guest_handoff`) | yeni yapay zekâ sohbeti sunucuda oluştuktan sonra açılan sayfada bir kez (`chat-start-signal.tsx`); hata, tavan ve aynı isteğin tekrarı sayılmaz. `guest_handoff`: misafir aramasından giriş sonrası açılan sohbet. Hazır katalog cevabıyla (modelsiz) açılan devirde olay açılışta değil, ilk mesaj kabul edilince gönderilir (`chat-client.tsx`); yalnız giriş yapmak ya da misafir araması sayılmaz |
| `spa_page_view` | `page_location_safe, page_referrer_safe, page_title_safe` | uygulama içinde başka sayfaya ya da başka sohbete geçiş (`gtm-client.tsx`); ilk yükleme, sorgu, sıralama ve filtre değişikliği üretmez. GTM bunu GA4 `page_view` olarak gönderir |
| `ai_chat_message` | `interaction_type` (`user_message`, `suggestion_click`) | sohbette mesaj / öneri seçimi (`chat-client.tsx`) |
| `view_item` | `item_id, item_name, store_name` | ürün sayfası (`product-analytics-client.tsx`) |
| `compare_products` | `compared_count, item_id` | sohbette karşılaştırma panelinin açılması |
| `chat_action_click` | `interaction_type` (`set_price`, `set_sort`, `remove_filter`, `compare`, `add_attribute`) | sohbette takip önerisi tıklaması (plan F3, karar 0246; `chat-follow-ups.tsx`) |
| `store_redirect_click` | `item_id, item_name, store_name` | ürün sayfasında `/git/…` tıklaması |
| `save_item`, `remove_saved_item` | `item_id, item_name, store_name` | ürün sayfası, sohbet kartı, liste kartlarındaki kalp (karar 0418), Kaydettiklerim |
| `select_category` | `category_name` | şu an tetikleyen yok (ana sayfa kategori seçicisi hero sadeleştirmesiyle kaldırıldı; ad izin listesinde kalır) |
| `discover_interaction` | `interaction_type` (`card_click`) | /kesfet kart tıklaması |
| `early_access_signup` | `method` (`web_form`) | erken erişim "az önce katıldı" |

Henüz yok: `sign_up`, `login` (giriş akışı netleşince ayrıca istenecek). `item_category` ürün sayfasında `category.name` ile gelir (kategorisiz üründe null). `store_redirect_click` yalnızca ürün sayfasında vardır; sohbet ürün kartları `/urun/…`'a gider (mağaza çıkışı ürün sayfasında), link-sonuç kartındaki `/git/` bağlantısında ürün kimliği yoktur (yalnızca teklif kimliği ve kaynak site adı) — bu yüzden orada olay gönderilmez.

Kişisel veri kuralları: arama ve sohbet metni, e-posta, telefon, ad, kullanıcı kimliği, IP
gönderilmez; `search_term` anahtarı her push'ta `null`dur. GA4'e `user_id` gönderilmez.
Sayfa görüntüleme GTM'deki Google etiketindedir; adres, yönlendiren ve başlık GTM yüklenmeden
önce ve her rota değişiminde `googlePageFields` ile arındırılıp `gtag('set', …)` edilir (karar 0339).
GTM yalnızca analitik rızasıyla yüklenir.

## Umami (tarayıcı, karar 0116)

Umami'ye (kendi sunucumuz) gönderilen olaylar yalnızca şunlardır. Yalnızca
`UMAMI_BASE_URL` + `UMAMI_WEBSITE_ID` tanımlı ve ziyaretçi analitik çerez rızası
vermişse gönderilir; `user_activity_event` sınıfından ve GA4'ten ayrıdır.

| Olay | Alanlar | Not |
| --- | --- | --- |
| sayfa görüntüleme | `url` (arındırılmış yol + yalnızca güvenli `utm_*`), `title` (= arındırılmış yol), `referrer` (dış: yalnızca köken) | Otomatik izleme kapalı; rota değişiminde elle, GA4 ile aynı süzgeç (`sanitizePage`). `/yonetim`, `/api`, `/giris/*`, `/abonelik-iptali` gönderilmez |
| `early_access_joined` | `campaign`, `source` (iniş sayfasındaki güvenli `utm_campaign` / `utm_source`; yoksa boş) | Erken erişim kaydı "az önce katıldı" durumundayken tek sefer (`sessionStorage` bayrağı). Kullanıcı kimliği, e-posta, hesap numarası YOK; `identify` çağrılmaz |

| `page_engaged` | `area` (sabit sözlük: `home`, `search`, `product`, `chat`, `trends`, `deals`, `discover`, `saved`, `history`, `alerts`, `blog`, `other`), `duration` (`0-10s`, `10-30s`, `30-120s`, `2-10m`, `10m+`) | Karar 0173. Sayfada GÖRÜNÜR kalınan süre, sayfa görüntüleme başına en fazla bir kez: rota değişiminde, sekme gizlenince ya da sayfa kapanırken (hangisi önce). Kesin süre gönderilmez. Umami ziyaret süresini son olaydan hesapladığı için tek sayfalık ziyaretler artık 0 sn görünmez |
| `product_opened` | `area` (tıklamanın yapıldığı sayfanın alanı) | Karar 0173. Aynı kökenli `/urun/:slug` bağlantısına tıklama (orta tık dahil). Ürün kimliği/slug'ı GÖNDERİLMEZ; hangi ürünün açıldığı zaten sayfa görüntülemesinde arındırılmış yol olarak vardır |
| `merchant_exit_clicked` | `area`, `surface` (`/git/:offerId?surface=` değeri; yalnızca `CLICK_SURFACES` listesinden, değilse `other`) | Karar 0173. Mağaza çıkış bağlantısına tıklama. Teklif/mağaza/fiyat GÖNDERİLMEZ. Attribution kaynağı `click` tablosudur (kural 8); bu olay onun yerine geçmez, `click` de davranışsal analitiğe kaynak olmaz (0049 §5) |

Ana sayfa + sohbet tek yüzeyi (karar 0204): `/?s=<id>` yol olarak `/sohbet/[id]`, `/?q=…` (misafir dahil) `/sohbet` gider (alan `chat`); konuşma kimliği, sorgu metni ve adımlar hiçbir olayda yoktur. GA4 aynı süzgeci kullanır.

Tüm Umami olaylarında adres, sayfa görüntülemesiyle AYNI arındırılmış yoldur (Umami'nin
kendi `location.href`'i kullanılmaz; betikte ayrıca `data-exclude-search`). Olay verisi
yalnızca bu tablodaki sabit sözlüklerden gelir; serbest metin, kimlik, IP gönderilmez.

Başka Umami olayı eklemek için önce bu tablo güncellenir.

## Arama

| Olay | Alanlar | Not |
| --- | --- | --- |
| `search_submitted` | `mode` (bugün yalnızca `text`), `query_norm` (en fazla 200 karakter), `result_count` | Yeni bir aramanın ilk sayfası; rızalı. Fotoğraf/link araması `ai_search_charge` hizmet kaydıdır, analitik olayı yazılmaz |
| `search_resolved` | `parser_tier`, `cache_hit`, `intent` | Maliyet analizi |
| `search_results_shown` | `result_count`, `tab` | Boş sonuç da sayılır |
| `clarification_shown` | `candidate_count` | Netleştirme çubuğu |
| `clarification_selected` | `category_path` | Tahminimiz yanlıştı demek |
| `tab_switched` | `from`, `to` | Sekme tanımları doğru mu |

`clarification_selected` oranı önemli: yüksekse ilk tahmin motoru zayıf demektir.

## Ürün ve çıkış

| Olay | Alanlar |
| --- | --- |
| `product_viewed` | `product_id` (rızalı; `source` bugün yazılmaz) |
| `alternatives_shown` | `product_id`, `count` |
| `alternative_clicked` | `from_product_id`, `to_product_id`, `list_position`, `matched_kind` (tanımlı, yazılmaz) |
| `merchant_exit` | `click_id`, `offer_id` (rızalı; fiyat ve mağaza `click`/`offer`'dan okunur, kopyalanmaz) |
| `price_history_expanded` | `product_id` |

`merchant_exit` `click` tablosuyla aynı olayı temsil eder; analitik kopyası
raporlama içindir, attribution kaynağı her zaman veritabanıdır.

İkisinin sınıfı farklıdır (0049 §5):

- `click` her çıkışta yazılır (CLAUDE.md kural 8).
- `merchant_exit` yalnızca analitik rızasıyla yazılır.
- `click` satırları davranışsal analitiğe, kullanıcı sayaçlarına ya da
  kullanıcı başına ilgi/segment üretimine **kaynak olarak kullanılmaz**.
  Kullanıcı davranışı ölçülecekse rızalı `merchant_exit` kullanılır.

`alternative_clicked` içindeki `list_position`, tıklanan alternatifin listede
kaçıncı sırada gösterildiğini; `matched_kind`, o sonucu üreten
`similarity_edge.kind` değerini taşır (`same`, `visual`, `semantic`,
`substitute`). Bu iki alan, hangi benzerlik türünün gerçekte tıklamayı ve
dönüşümü sürüklediğini ölçmek içindir; sıralama ağırlıkları buna göre
güncellenir (`docs/search.md`).

## Olay kimliği ve şema sürümü (karar 0100)

`user_activity_event` satırları `event_id` (UUID) ve `schema_version` taşır:

- `schema_version = 1`: eski biçim, `event_id` NULL. Mevcut satırlar bunlardır.
- `schema_version = 2`: `event_id` zorunlu. Yeni yazıcı bunu yazar.
- `(user_id, event_id)` tekildir; aynı kimlik ikinci kez gelirse olay yazılmaz ve
  sayaç artmaz (`recordActivity` → `duplicate`). `merchant_exit` kimliği
  `click_id`'den türetilir, yani aynı çıkış bir kez yazılır.
- Kimlik rıza kapısını değiştirmez: rıza yoksa hiçbir şey yazılmaz.
- Sürüm değişikliği: yeni sürüm numarası, bu bölümde biçim notu ve okuyan kodda
  eski sürüm dalı birlikte eklenir; eski sürüm satırları silinmez.

## Hesap

| Olay | Alanlar |
| --- | --- |
| `login_modal_shown` | `trigger` (search_limit/save/alert/ai_search) |
| `login_requested` | — |
| `login_completed` | `is_new_user`, `provider` |
| `logout_completed` | — |
| `session_revoked` | — |
| `consent_changed` | `kind`, `granted`, `source`, `text_version` |

`source` ve `text_version` 0037 ile eklendi; ondan önceki satırlarda boştur
("sürümsüz kayıt") ve bu satırlar geçerli kararlardır.

Bu dördü hizmet/güvenlik sınıfındadır ve analitik kanalına gönderilmez. Her
biri bir tabloya karşılık gelir:

- `login_completed` → `auth_event`, `kind` değeri `sign_up` ya da
  `sign_in`.
- `logout_completed` → `auth_event`, `kind` değeri `sign_out`.
- `session_revoked` → `auth_event`, `kind` değeri `session_revoked` (yönetim
  oturum politikası ya da tüm cihazlardan çıkış).
- `consent_changed` → `user_consent` (geçmiş tablosu: kod yalnızca INSERT yapar).

`auth_event` cihaz/tarayıcı/ülke bilgisini yalnızca kaba sınıf olarak
taşır (0049 §9). `login_modal_shown` ve `login_requested` analitik
sınıfındadır ve bugün yazılmaz.

## Kaydetme ve alarm

| Olay | Alanlar |
| --- | --- |
| `item_saved` | `product_id`, `source_creator_id` (tanımlı, yazılmaz; kaynak `saved_item`) |
| `item_unsaved` | `product_id` (tanımlı, yazılmaz) |
| `alert_created` | `kind`, `product_id` |
| `alert_triggered` | `kind`, `product_id` |
| `alert_email_opened` | `kind` |

## Creator

| Olay | Alanlar |
| --- | --- |
| `creator_profile_viewed` | `creator_id`, `referrer` |
| `collection_viewed` | `collection_id` |
| `creator_followed` | `creator_id` |
| `collection_item_added` | `creator_id`, `product_id` |

## Keşfet ve trend

| Olay | Alanlar |
| --- | --- |
| `discovery_viewed` | `slot_date` |
| `discovery_item_clicked` | `product_id`, `source` (curated/organic) |
| `trend_viewed` | `slug` |

`discovery_item_clicked` içindeki `source` alanı, seçilmiş havuzun gerçek
keşiflere göre ne kadar iyi çalıştığını gösterir.

## api_usage ile ilişki

Analitik olayları ürün davranışını ölçer; `api_usage` maliyeti ölçer. İkisi
`session_id` üzerinden birleştirilerek oturum başına gelir ve maliyet
hesaplanır. Bu birleştirme birim ekonomisi raporunun tamamıdır.

## Türetilmiş niyet sinyalleri

Bu bölümdeki sinyaller **olay değildir**; hiçbiri doğrudan gönderilmez. Var
olan olaylardan (`product_viewed`, `search_submitted`, filtre kullanımı)
periyodik bir işle türetilir — `similarity_edge.kind = 'substitute'`
kenarının tıklama ve dönüşüm verisinden öğrenilmesiyle aynı ilkeyi izler
(`docs/architecture.md`, "4. Benzerlik").

Örnekler:

- Aynı ürüne tekrarlanan `product_viewed`
- Aynı kategoriye kısa aralıklarla geri dönüş
- Fiyat filtresi kullanım sıklığı

Bu sinyaller yalnızca toplu/istatistiksel biçimde sıralama ve öneri
ağırlıklarını beslemek için kullanılır. **`app_user` üzerinde kalıcı bir alan
ya da ayrı bir "kullanıcı segmenti" kolonu olarak yazılmaz** — sinyal her
koşuda yeniden hesaplanır, saklanan bir kimlik veya etiket değildir.
Kişiselleştirme rızası (`user_consent.kind = 'personalization'`, bkz.
`docs/kvkk.md`) reddedilmişse bu türetme o kullanıcı için hiç çalışmaz.

## Veri setleri (karar 0103)

`product_viewed` ve `merchant_exit` toplulaştırılmış, k-eşikli veri setlerinin
kaynağıdır (`packages/core/src/data-intelligence`); arama, gösterim, tıklama ve
satın alma olayları birbirine karıştırılmaz. Üretim ve dışa aktarım hukuki
onaya bağlıdır (varsayılan kapalı). Yeni olay yazılırsa önce buradaki sınıf
tablosu, sonra `COLLECTION_AUDIT` güncellenir.

## Gönderilmeyecekler

- E-posta adresi, ad, IP — analitik yükünde kişisel veri taşınmaz
- Ham sorgu metni değil, normalize edilmiş hali (`query_norm`, en fazla 200
  karakter)
- Rıza verilmemişse kişiselleştirmeye dair hiçbir olay
- Analitik rızası yoksa ya da bilinmiyorsa hiçbir analitik olayı
- Ham user agent, ülke ya da konum: analitik olaylarında yok. Kaba
  cihaz/ülke yalnızca güvenlik bağlamında `auth_event`'te tutulur.
- Sohbet paylaşım anahtarı (`/paylas/sohbet/<anahtar>`, karar 0256) yetkidir: sayfa görüntülemesi
  genel şablona iner, paylaş eylemi için olay tanımlı değildir.
- Token, çerez değeri, istek başlığı ya da gövdesi: hiçbir olayda yok.
  Olay kolonları tiplidir; serbest `metadata` alanı yoktur.
