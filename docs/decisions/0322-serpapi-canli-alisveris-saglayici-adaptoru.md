# 0322 — SerpApi Google Shopping canlı ürün sağlayıcısı (Faz A: adaptör, Faz B: koruma ve kredi sınırları)

**Durum:** TASLAK. Kabul edilmedi. **Hiçbir özellik etkin değil**: bayraklar boş gelir, modüller sohbete/arama
sayfasına bağlı değil ve hiçbir yerden çağrılmıyor. **Ticari kullanım hakları doğrulanmadı** (aşağıda "Hukuki
açık noktalar"); hukuki onay olmadan üretimde açılmaz ve mevcut izin kuralları gevşetilmedi.
**İlişkili:** 0102/0106 (internet ürün araması), 0273-0312 (araştırma, Director), CLAUDE.md kural 1/3/8/9.
**Numara notu:** 0316 başka bir dalda alınmış; 0317-0319 paralel çalışmalar için boş bırakıldı.

## Bağlam

İnternet ürün araması (0102/0106) Gemini grounding ile çalışır, varsayılan kapalıdır. Google Search Suggestions
çubuğu zorunludur, sonuç önbelleği/saklaması yasaktır, görsel alınmaz. Bağımsız bir yerel prototipte
(repo dışı) SerpApi Google Shopping + `google_immersive_product` gerçek yanıtlarla ölçüldü: 6 sorgu, ürün adı,
fiyat (TRY), görsel, mağaza adı hep geldi; **doğrudan mağaza bağlantısı liste yanıtında yoktur**, yalnızca ürün
başına ek `immersive` çağrısıyla gelir (1 ek kredi). Gerçek yanıtlarda aynı `product_id` birçok satırda farklı
satıcı, fiyat ve çözümleme belirteciyle gelir (iPhone aramasında 27 satır = 10 ürün = 26 teklif).

Kapatılmış bir taslak (PR #122, "0107 sağlayıcı seçenekleri") SERP API'lerini "Önerilmez" saymıştı (Google
şartları, hukuki risk) ve gerçek yanıt biçimi doğrulanmadan sağlayıcı kodu yazılmamasını istemişti. İkinci
koşul artık karşılandı; birincisi **açık bir ürün sahibi/hukuk kararıdır** (aşağıda madde 1).

## Karar (Faz A)

1. **Tek orkestrasyon.** İkinci bir sistem kurulmaz. `packages/core/src/web-search/` içinde sağlayıcı arayüzü
   (`ExternalProductProvider`, `live-types.ts`) tanımlandı; bayrak, bütçe, kişi limiti, kilit ve `api_usage`
   mevcut `service.ts` akışının işidir (Faz B'de sağlayıcıdan bağımsız hale getirilir). `research/` (Perplexity,
   metin araştırması) ayrı kalır. Repoda `external-search/` diye bir modül yoktur.
2. **Sağlayıcı yalnız VERİ çeker ve normalize eder.** Sayaç, `api_usage`, ortam değişkeni, Redis, DB bilmez
   (testle korunur: `serpapi/isolation.test.ts`). Anahtar açıkça verilir, hata nesneleri yalnız sabit kod taşır.
3. **Üç ayrı kimlik uzayı:** `LiveProductId` (`lp_…`, harici ürün), `LiveOfferId` (`lo_…`, bir ürünün bir mağaza
   teklifi: liste satırı ya da çözümlenmiş satıcı satırı). Katalog `productId` (sayı) ile karışamaz. Kimlikler
   geçicidir, saklanmaz.
4. **Ürün birden çok teklif taşır.** Aynı `product_id` satırları düşürülmez; her satır ayrı liste teklifidir.
   Yalnızca birebir aynı teklif (ürün + mağaza + fiyat) tekrarı düşer.
5. **Eksik alan doldurulmaz.** Fiyat yalnız TRY işaretli tek tutardır ve varsa sayısal alanla uyuşmalıdır;
   yabancı para birimi/uyuşmazlık `invalid` olur ve TL'ye çevrilmez. Fiyat güven sınıfı `listed` (sağlayıcı
   listesi; sayfada doğrulanmış DEĞİL). Başlık/ürün kimliği olmayan satır düşer; sebebi sayılır.
6. **Doğrudan bağlantı yalnız tıklama anında** (`resolve`, ürün başına +1 kredi), yalnız bir mağaza satırından
   alınır, mevcut `toSafePublicUrl` + `looksLikeProductPage` ile doğrulanır (https, Google/kategori/arama/kök
   sayfa değil, izleme parametresi atılır). Adres üretilmez. Listedeki mağazanın bağlantısı yoksa başka mağazanın
   bağlantısı yerine geçmez; yalnız etiketli "diğer satıcılar" olarak döner.
7. **Eşleşme durumları:** `exact`, `price_changed` (güncel teklif açıkça ayrı), `price_unknown`,
   `store_not_in_offers`, `no_offers`; uyarılar: başlık/hat/varyant çelişkisi (mevcut `sameProductLine`,
   `sameVariant`, `extractFeatures` yeniden kullanılır).
8. **Tutamaç sunucuya özgüdür.** Sağlayıcı belirteci `LiveResolveHandle` içinde tutulur; `JSON.stringify` ve
   `util.inspect` içeriği göstermez; yalnız `engine` + `page_token` alanları sağlayıcıya gider.
9. **Görsel adresi alanı vardır** (`LiveImage`, yalnız beyaz listedeki sağlayıcı adresleri); gösterim kararı
   ayrı izin bayraklarına bağlıdır ve Faz A'da yoktur.
10. **Kalıcı Google Shopping kataloğu OLUŞTURULMAZ.** Hiçbir tip kalıcı kayda dönüştürülmek için tasarlanmadı.

## Faz B kararları (taslak; uygulandı, bağlanmadı)

1. **Tek koruma akışı:** `web-search/guard.ts` (`runGuarded`) Gemini grounding'den olduğu gibi çıkarıldı:
   tek-uçuş kilidi (Redis `SET NX PX`) -> bütçe ayırma -> kişi limiti -> sağlayıcı -> kesinleştirme -> kayıt -> kilit
   bırakma. Sıra, fail-closed davranışı, iade/kesinleştirme kuralı ve kilit anahtarı DEĞİŞMEDİ (mevcut 78
   `web-search` testi ve kilit anahtarı eşdeğerlik testi korur). `service.ts` yalnız Gemini adımlarını verir;
   `live-service.ts` SerpApi adımlarını verir. İkinci bir orkestrasyon yoktur.
2. **Kredi modeli:** 1 SerpApi çağrısı = 1 kredi. **Arama** (liste) ve **ürün detayı** (tıklama anında mağaza
   bağlantısı, `immersive`) ayrı sayılır ve ayrı `api_usage` işlemi yazar (`live_shopping_search`,
   `live_shopping_resolve`). Hesap ucu (plan kontrolü) kredi sayılmaz (doğrulanmadı, aşağıda).
3. **Sınırlar** (Europe/Istanbul pencereleri; ortam değişkeni yalnız DÜŞÜRÜR, tavanı yükseltmek kod değişikliği
   ve yeni karar ister):

   | Pencere | Varsayılan | Kod tavanı |
   |---|---|---|
   | Sistem aylık (arama + detay) | **200** | 200 |
   | Sistem günlük | 20 | 40 |
   | Sistem saatlik | **40** | 40 |
   | Kullanıcı arama (saat / gün) | 3 / 8 | 5 / 15 |
   | Kullanıcı ürün detayı (saat / gün) | 6 / 16 | 10 / 30 |

   Sistem tavanları toplam krediyedir; arama/detay sayaçları ayrıca ölçülür (`readLiveUsage`). Günlük, kullanıcı
   ve alt-pencere değerleri ÖNERİDİR (ürün sahibi onayı bekler); aylık 200 ve saatlik 40 verilen karardır.
4. **Atomiklik:** tek Lua betiği 8 sayaca birden yazar (sistem ay/gün/saat toplam + işlem türü, kullanıcı saat/gün
   işlem türü); biri doluysa HİÇBİR sayaç değişmez ve ret nedeni döner (`system_month|day|hour`, `user_hour|day`).
   Gerçek Redis ile doğrulandı: 100 eş zamanlı çağrıda tam 40 izin; 500 karışık çağrıda tam 200; tek kullanıcı
   50 eş zamanlı aramada tam 3. Hiç denenmediyse (`attempts = 0`) kredi iade edilir; istek gittiyse hata dönse
   de sayılır.
5. **Fail-closed:** kota doluysa, Redis (kilit ya da bütçe) erişilemezse ya da Redis yanıtı biçimsizse SerpApi
   ÇAĞRILMAZ (`limited` / `unavailable`).
6. **Plan kapısı (ücretli plana otomatik geçiş YOK):** çağrıdan önce ücretsiz hesap ucu okunur (60 sn önbellek,
   eş zamanlı kontroller tek çağrıya birleşir, hata 15 sn). Yalnız `Free Plan` ve aylık hak ≤ 250 iken, kalan kota
   > 0, sağlayıcı aylık kullanımı < 200 ve saatlik kullanım < 40 iken izin verilir; plan adı farklıysa, alan
   eksikse ya da hesap ucu hata verirse engellenir. Kodda plan yükseltme/ödeme yolu yoktur (testle korunur).
   SerpApi'nin kendi tarafında otomatik ücretli geçişin kapalı olduğu **doğrulanmadı**: panelde ödeme yöntemi
   tanımlı olmadığı elle teyit edilmelidir.
7. **`api_usage`:** `operation`, `model_version = serpapi:google_shopping`, `units = 1`, `cost_micros = 0`
   ("fiyatlanmamış": ücretsiz planda artımlı maliyet yok; ücretli plan için fiyat kuralı ayrıca eklenir),
   `latency_ms`; sorgu, ürün, mağaza, belirteç ve anahtar KAYDA GİRMEZ. Migration gerekmez. CLAUDE.md kural 9
   yalnız model çağrılarını sayar; SerpApi model değildir, aynı denetim ilkesi gönüllü uygulanır.
8. **Bayraklar (hepsi boş/kapalı):** `LIVE_SHOPPING_ENABLED`, `SERPAPI_API_KEY` (sır, yalnız sunucu), üretimde ayrıca
   `LIVE_SHOPPING_LEGAL_APPROVED`; `WEB_SEARCH_LEGAL_APPROVED` SerpApi yerine GEÇMEZ. Sınır değişkenleri:
   `LIVE_SHOPPING_MONTHLY_CAP`, `_DAILY_CAP`, `_HOURLY_CAP`, `LIVE_SHOPPING_USER_{SEARCH,RESOLVE}_{HOUR,DAY}`.
   Enjekte edilen sağlayıcı bayrak kontrolünü atlatmaz.
9. **Mağaza eşleşmesi sıkılaştırıldı** (yanlış satıcıya yönlendirme): `exact` yalnız harf/aksan/noktalama/alan adı
   uzantısı farkıdır; `variant` yalnız gürültü sözcüğü farkıdır ("MediaMarkt Türkiye"/"MediaMarkt Pazaryeri") ve
   fiyat da BİREBİR aynıysa kabul edilir; başka sözcük içeren ad ("Apple"/"Troy Apple Premium Partner") ASLA aynı
   mağaza sayılmaz, içerme kuralı yoktur. Gerçek veride (90 farklı mağaza adı) yeni kural yalnız 8 çifti
   ilişkilendirir (hepsi aynı markanın yazım biçimi) ve eski içerme kuralının birleştireceği iki yanlış çifti
   ("Apple"/"Troy Apple Premium Partner", "Apple"/"Gürgençler Apple Premium Reseller") ayrı tutar.
10. **Faz B'de YAPILMAYANLAR:** sohbete/arama sayfasına bağlama, arayüz, politika (`assessCatalogAdequacy`), kullanıcı
    izin listesi, admin `config-view`, görsel gösterimi, geçici havuz, karşılaştırma/danışman. Bunlar Faz C-D.

## Faz C-1 kararları (taslak; uygulandı, bağlanmadı): katalog yeterliliği ve harici ürün uygunluğu

Dört saf modül (`web-search/live-*.ts`; model, DB, ağ, ortam, saat yok). Sohbete bağlı DEĞİL, SerpApi hiçbir yerde
etkin değil, mevcut arama kodu (kural motoru, `search/`, `chat/`) DEĞİŞTİRİLMEDİ.

1. **`assessTitleFit`** (`live-title-fit.ts`): bir başlık sorgunun hedeflediği ürün türünün kendisi mi? Mevcut
   sistemleri yeniden kullanır: kural motoru (`ruleplanFor` + `titleOutcome`; karar 0225, 0313-0315: tür × aksesuar
   sınıfı, bağlamsal istisna, olumsuzluk, asıl ad), çok dilli parça/aksesuar ayrımı (`isPartOrAccessory`, karar
   0273) ve istenen sınıf (`classAtoms`, karar 0265). Eklenen tek şey **tema niteleyicisi** denetimidir: tür sözü
   hemen ardından "temalı/tasarımlı/desenli/baskılı/figürlü/şeklinde/konseptli" gelip niteleyiciden sonra tür sözü
   yeniden geçmiyorsa ("Klavye Tasarımlı Yapboz") ürün o türün kendisi değildir. Karar sorgunun türüne bağlıdır:
   "kulaklık" için kılıf ana ürün değil, "kulaklık kılıfı" için ana üründür. "-sız" ekli parça sözü yokluktur
   ("Aksesuarsız Kutu" telefonu parça yapmaz).
2. **Harici uyum katmanı** (`live-fit.ts`): her teklifin KENDİ başlığı `assessTitleFit` ile ve bütçeyle
   değerlendirilir. `fit` (ana ürün + bütçeye uyan teklif), `demoted` (aksesuar/parça/tema: ELENMEZ, ana
   ürünlerin altına iner; kural motorunun `soft_penalty` ilkesi), `rejected` (açık olumsuzluk ya da bütçeye uyan
   teklif yok). **Bütçe SERT ve deterministik:** kuruş tamsayısı, sınırlar dahil (5.000 TL dahil, 5.000,01 TL
   hariç); bütçe varken fiyatsız/geçersiz fiyatlı teklif uygun değil; teklif bazlı (bütçeye uyan başka mağaza
   teklifi ürünü ayakta tutar, yalnız o teklif uygun sayılır); aksesuar bütçe dışıysa o da elenir. Katalogdaki
   koşullu kural (`conditional_exclude`, `minMainInPool` = 10) aynı biçimde havuz düzeyinde uygulanır.
3. **`assessCatalogAdequacy`** (`live-adequacy.ts`): ham sayı tek kriter değildir. Girdi mevcut aramanın çıktısıdır
   (`outcome.mode`, ürün başına `match.tier`/`relaxed`, `trace.truncated`, `droppedForPrice`, `minPrice`, `inStock`,
   `foreignPrice`). Uygun ana ürün: `match.tier = exact`, sert gevşetme yok (`category`, `token:*` uygun değil;
   `color`/`size` yumuşak; `typo`/`alias` nötr), `assessTitleFit` ana ürün, bütçe içi (bütçe varken fiyatsız değil),
   stokta. Karar: `unknown` (arama kesildi ve yeterli kanıt yok: "yok" denmez, karar 0206/0226) > `inadequate`
   (boş sonuç, yalnız yakın sonuç, uygun ana ürün yok) > `thin` (1..2 uygun ya da hepsi yumuşak gevşetilmiş/yaklaşık
   fiyatlı) > `adequate`. Nedenler sabit kodlardır (`no_results`, `no_exact_match`, `all_accessory_or_part`,
   `constraint_relaxed`, `budget_excludes`, `out_of_stock`, ...).
4. **Kullanım kararı** (`decideLiveSearch`, `live-decision.ts`): Gemini karar VERMEZ (0275/0310). Öncelik: canlı
   erişilemez > aynı istek zaten yapıldı > sohbet tavanı > kullanıcı isteği > otomatik. **Otomatik kullanım yalnız
   `inadequate` iken**; `thin`, `adequate` ve `unknown` (kesilmiş: katalog yeniden denenir) için otomatik çağrı
   yapılmaz (ücretsiz plan 200 kredi/ay).

### Eşik kaynağı ve ölçüm (DB'siz; kayıtlı benchmark verisi)

`ADEQUATE_MIN_QUALIFYING = 3`. Kaynak: dondurulmuş kapı baseline'ı (`gate-baseline.json`: gerçek `searchByIntent` çıktısı
+ hakem etiketi, 51 sorgu) ve etiketli katalog (`labeled-catalog.json`, 306 ürün, `ai_preliminary` = insan onaylı
değil). Hakemin "primary" saydığı kart sayısı sorgu başına 3 değerini hiç almıyor: 0-2 (12 sorgu) dar/yok sorgular,
4+ (39 sorgu) sağlıklı sorgular; 3 bu boşluktaki en küçük tamsayı. `live-calibration.test.ts` bunu veriden yeniden
doğrular (baseline ya da kurallar kayarsa eşik yeniden türetilir; tabanı geçirmek için güncelleme yasak, 0304).

Ölçülenler (tüm kartlar `exact` varsayımıyla; ALT SINIR):

| Ölçüm | Sonuç |
|---|---|
| Sağlıklı sorgularda (hakem primary ≥ 4) "yeterli" | **39/39** (sahte tetikleme, yani kredi israfı YOK) |
| Dar/yok sorgularda (hakem primary ≤ 2) "yeterli değil" | 6/12 (en az biri `inadequate`) |
| "Katalogda olmayan" sorgular (matkap, scooter, bebek arabası) | yalnız scooter yakalanıyor |
| Ana ürün sorgularında `isMain` (etiket: main + tür) | kesinlik 0,82 / duyarlılık 0,94 |
| Aksesuar sorgularında istenen sınıf | kesinlik 0,66 / duyarlılık 1,00 |
| Etiketli aksesuar/parça sızıntısı (ana ürün sorgularında) | 36/67 (%54), hepsi kural setinin tanımadığı türlerde |
| Kural motoru tek başına vs hakem ("main" kartı "primary" mi) | kesinlik 0,58 (yetersiz: eşleşme katmanı şart) |

**KALİBRE EDİLEMEYEN (DB'li canlı ölçüm gerekir, yapılmadı):** baseline kart başına `match.tier`, `relaxed`, sonuç kipi
ve `truncated` taşımaz. Bu sinyallerin anlamı koda işlendi (`exact` olmayan uygun değil, sert gevşetme uygun değil,
kesilmiş katalog `unknown`) ama eşikleri `bench:search` (üretim, salt okunur) ile ölçülmeden doğrulanmış sayılamaz.
Özellikle "katalogda olmayan ürün" tespiti (matkap, bebek arabası aksesuarları) bu sinyalleri ister.

### Bulunan mevcut kapsam boşlukları (kural seti DEĞİŞTİRİLMEDİ; arama davranışını değiştirir, ayrı karar ister)

- Kural setinin tanımadığı türlerde (tv, omuz çantası, airfryer, matkap, scooter, bebek arabası) aksesuar/parça ana
  ürün görünür; harici ürünlere de aynı boşluk yansır.
- Türkçe **"Klavye Bilek Desteği/Dayanağı"** ana ürün görünür (İngilizce "Wrist Rest" yakalanır).
- **"klavye switch"** sorgusunda (kullanıcı switch istiyor) kural motoru switch ürününü aşağı iter (katalogla aynı).
- Kural motoru varsayılan `SEARCH_RULES_MODE=off` kipinde Türkçe aksesuarı hiç tanımaz (ölçüldü: iPhone kılıfı, kulaklık
  kılıfı "main(legacy)"). **Ürün kararı (ADR, onay bekliyor):** harici ürünlere kural motoru katalogdaki kipten
  bağımsız `on` semantiğiyle uygulanır (harici yüzey yenidir; daha sıkıdır, gevşetme değildir).

## Nihai mimaride korunacak gereksinimler (Faz A-C1 uygulamaz)

- **Karşılaştırma ve AI danışmanlık:** kanıta bağlı, kademeli. `ProductRef = catalog | live` birleşimi, danışman
  `ProductEvidence` için `origin` ve `tier: title_only`; özellik çıkarımı yok, değer yalnız sağlayıcı metninde
  birebir geçiyorsa ve alıntı doğrulayıcıdan geçiyorsa; `segments[]` içinde `E (haricî)`; ayrı bayrak
  (`LIVE_SHOPPING_EVIDENCE`, kapalı). Üçüncü taraf başlığın Gemini'ye gitmesi ayrıca karar/hukuk ister (0090).
- **Ürün görselleri (zorunlu bileşen):** mod `off | hotlink | proxy`, üretimde ayrıca ayrı hukuki izin bayrağı.
  Üçüncü taraf CDN'e (gstatic) hotlink, CLAUDE.md'nin kullanıcı IP'si ilkesiyle çelişebilir; `proxy` hak sorusu
  doğurur. Mağaza sayfası görseli (`store-image.ts`) ve tam eşleşmede katalog görseli mevcut seçeneklerdir.
- **Geçici sohbet sonuç havuzu:** kalıcı katalogdan ayrı, `LivePoolStore` arayüzü (`NoopPool` varsayılan,
  `RedisPool` kısa TTL), saklama/önbellek **hak doğrulanana kadar kapalı**.
- **Gereksiz çağrı önleme:** deterministik `LiveRequestKey` (normalize ürün kelimeleri + sabit `gl/hl/location`;
  bütçe, sıralama, sekme anahtarı değiştirmez), karar tablosu (`skip_catalog_adequate`, `skip_same_key_recent`,
  `reuse_pool`, `call`), sohbet başına tavan, içeriksiz defter.
- **Katalog yeterliliği yalnız sonuç sayısı değildir:** `outcome.mode`, `match.tier/score`, `trace.stage` ve
  `truncated` (kesilmiş = `unknown`, canlı arama yok), `relaxed`, `droppedForPrice`, bütçeye uyan tam eşleşme,
  aksesuar oranı, `brand_exclude_unresolved`. Eşikler `bench:search` ile ölçülür (karar 0304).
- **Mevcut kategori, negatif eşleşme ve aksesuar denetimleri harici ürünlere de uygulanır** (aynı başlık
  üzerinden; ikinci bir kural seti yazılmaz). Faz A, `LiveProduct.title` ve teklif başlığını bu denetimlere
  beslenebilir biçimde taşır; denetimi çalıştırmaz.
- **Ücretsiz plan, otomatik ücretli geçiş yok:** aylık tavan 250'nin altında, saatlik tavan 50'nin altında;
  plan adı "Free Plan" değilse veya kalan kota rezervin altındaysa fail-closed (`account()` bunun içindir).

## Hukuki açık noktalar (hiçbiri onaylı varsayılmıyor)

1. Google şartları (sonuç kazıma) ve #122'deki "Önerilmez" sonucu; CLAUDE.md "scraping birincil kaynak olmaz".
2. SerpApi Hizmet Şartları: ücretsiz planda ticari kullanım, son kullanıcıya gösterim, saklama/önbellek, atıf.
   **Şartlar okunmadı** (yalnız API ve fiyat sayfaları).
3. SerpApi "Legal Shield" yalnız Production plan ve üstünde; ücretsiz planda yok.
4. Başlık, fiyat (mağaza verisi), puan ve marka adlarını gösterme hakkı.
5. Görsel hakkı: gstatic ve SerpApi proxy küçük resimleri; hotlink/proxy.
6. Mağaza bağlantısındaki izleme parametrelerini atmak, `sponsored`, `click` kaydı yok; kural 8 istisnası bugün
   yalnız Google grounding için yazılı.
7. Çözümleme tutamacının ve geçici havuzun saklanması.
8. KVKK: kullanıcı sorgusunun SerpApi'ye (ABD) ve oradan Google'a aktarımı; alıcı listesi, aydınlatma, sözleşme.
   SerpApi arama parametrelerini ve sonuçlarını saklar (ZeroTrace yalnız Enterprise).
9. Üçüncü taraf fiyatı gösterme (tüketici mevzuatı), "fiyat farklı" metni.
10. Üçüncü taraf başlığın Gemini'ye gitmesi (0090 sınırı).
11. Katalog mağazalarının canlı sonuçla yinelenmesi (komisyon etkisi; `loadCatalogHosts` süzgeci korunur).

## Doğrulanmamış varsayımlar (Faz E'de, onayla ve ücretsiz kotayla ölçülecek)

- "Sonuç yok" durumunda HTTP 200 + `Google hasn't returned any results for this query.` hatası (adaptör bunu
  boş sonuç sayar; sentetik fixture, canlı ölçülmedi).
- Aynı isteğin 1 saat içinde ücretsiz/sayılmaz olduğu (belge söyler; ölçülmedi, sayaçlar her çağrıyı 1 sayar).
- `immersive` belirtecinin geçerlilik süresi; `more_stores` davranışı; "fiyat farklı" durumunun canlıda görülmesi
  (şimdilik yalnız birim testte).
- Hesap ucunun (`account.json`) arama olarak sayılmadığı (prototipte sayaç tutarlıydı, belgeden doğrulanmadı).
- SerpApi aylık sayacının sıfırlandığı an (hesap faturalama dönemi) ile bizim Europe/Istanbul takvim ayımız
  hizalı olmayabilir; plan kapısı sağlayıcının kendi `this_month_usage` değerini de denetler, bu yüzden hata
  muhafazakâr yöndedir (erken durdurur). Hizalama Faz E'de ölçülür.
- SerpApi tarafında otomatik ücretli plana geçişin ya da aşım ücretinin kapalı olduğu (panel/belge teyidi yok).

## Fazlar

| Faz | İş | Durum |
|---|---|---|
| 0 | Bu taslak; hukuk listesi; CLAUDE.md güncellemesi (kural 8 istisnası, kural 3/9 notları) **önce**, kod sonra | Taslak |
| A | Sağlayıcı adaptörü: istemci, normalize, eşleşme, çözümleme, testler, sentetik fixture | Yapıldı (bağlanmadı) |
| B | Ortak koruma akışı (`guard.ts`), kredi sınırları (atomik Redis), plan kapısı, `api_usage` kaydı, sıkı mağaza eşleşmesi | Yapıldı (bağlanmadı) |
| C-1 | `assessCatalogAdequacy`, harici ürün uyum katmanı, kullanım kararı (saf, benchmark verisiyle doğrulanmış) | Yapıldı (bağlanmadı); DB'li kalibrasyon bekliyor |
| C-2 | Sohbet akışına bağlama (`chat-results.tsx`), `LiveRequestKey`, kullanıcı aksiyonu | Beklemede |
| D | Tıklama çözümleme rotası, kart arayüzü, görsel modu | Beklemede |
| E | Canlı ölçümler, gerçek sohbet kabul testi (`/?s=<id>`) | Beklemede |

## Reddedilen alternatifler

- **Ayrı bir `external-search` orkestrasyonu:** mevcut `web-search` korumalarını çoğaltır; reddedildi.
- **Aynı `product_id` satırlarını tek ürün/tek teklife indirmek:** en ucuz satıcı dahil gerçek teklifleri kaybettirir
  (gerçek veride iPhone aramasında 27 satırın 17'si); reddedildi.
- **SerpApi `max_price` ile bütçeyi sağlayıcıya yaptırmak:** prototipte 7 fiyatsız yakın-mağaza ürünü döndü;
  bütçe sunucuda `extracted_price` üzerinden süzülür.
- **Katalog satırı (`product`/`offer`) yazmak:** doğrulanmamış veriyi katalog gibi göstermek (0102 ile aynı gerekçe).
- **Liste anında tüm ürünlerin bağlantısını çözmek:** ürün başına +1 kredi, ücretsiz kotada (250/ay) uygulanamaz.
- **Gerçek yanıtları repoya fixture yapmak:** hak doğrulanmadı; yalnız sentetik fixture eklenir, gerçek yanıtlar
  yerel çevrimdışı testte `SERPAPI_RAW_DIR` ile kullanılır.

## Faz C-1 ek: B/C düzeltmesi ve gerçek arama çıktısı ölçümü

- **B:** parça/aksesuar tespiti başlığın asıl adı (`titleHead`) üzerinde. **C:** aksesuar sorgusunda istenen sınıf
  doğrulanamıyorsa ürün `uncertain` (ana değil, ilgisiz de değil); yalnız belirsiz ürün varsa karar `thin`
  (`unverified_only`), otomatik canlı çağrı tetiklenmez. Yalnız harici katman; katalog kuralları değişmedi.
- Ölçüm: `live-calibration.integration.test.ts` (`ADEQUACY_CAPTURE_OUT` ayarlıysa), geçici izole Postgres, 306 ürünlük
  dondurulmuş katalog. Baseline değişmedi. Sonuçlar ve sınırlar için bkz. Faz C-1 raporu; otomatik yönlendirme
  güvenilir bulunmadı (sohbet entegrasyonu onay bekliyor).

## Faz C-1 tamamlama: varyant denetimi, kalibrasyon ölçümü, teknik borç (2026-12-18)

**Durum:** hâlâ TASLAK; hiçbir şey sohbete bağlı değil, SearchApi.io etkin değil, gerçek sağlayıcı çağrısı yapılmadı.

### Varyant denetimi (SearchApi prototipinden alınan eksikler)

Bağımsız SearchApi prototipinin (gerçek yanıtlarla ölçülmüş) kontrolleri SerpApi hattıyla karşılaştırıldı; yalnız
gerçekten eksik olanlar tamamlandı. `live-variant.ts` (saf, `query.ts`e dokunmaz; Gemini/katalog davranışı
değişmedi):
- Model işareti (`17` / `17e`), ürün hattı (Pro / Pro Max), kapasite (TB/GB), hacim (ml/l) çelişkisi teklifi ELER.
- Yalnız renk farkı ELEMEZ, `otherColors` olarak ayırır. Çok renkli başlıkta mağaza adresindeki `renk=`/`color=`
  ipucu bunlardan biriyse o kullanılır, değilse renk belirsiz kalır (tahmin edilmez).
- `matchLiveOffer`: diğer satıcılar `alternatives` / `otherColors` / `excluded` (nedenle) olarak ayrılır; aynı mağazanın
  aynı fiyatlı ama farklı renkli satırları `ambiguous_variant` uyarısı verir; çözümlenen satır seçilirken listedeki
  başlıkla çelişen satırlar geriye düşer. Kampanya indirimi (`originalPriceKurus`, isteğe bağlı alan) ve açık
  "stokta yok" ayrıntısı döner. SerpApi `immersive` mağaza satırında üstü çizili fiyat ve stok alanı YOKTUR
  (ham veride ölçüldü); alanlar bunu veren sağlayıcılar içindir.
- Mağaza adı karşılaştırması: tek harfli/rakamlı ayırt edici sözcükler ("Mağaza A" / "Mağaza B") artık atılmıyor;
  önceden iki farklı mağaza aynı sayılabiliyordu. Noktalı hukuki kısaltmalar ("A.Ş.", "Ltd. Şti.") ayırt edici sayılmaz.
  Testli (`live-match.test.ts`).
- Ölçüt: yalnız SerpApi'ye bağlı olmayan veriyle (`live-provider-contract.test.ts`, SearchApi kimlikli sentetik
  sağlayıcı: arama, çözümleme, bütçe, `api_usage`, hata kodları).

### Teknik borç: SearchApi.io için kalan sağlayıcı bağımlılıkları (BİLİNÇLİ OLARAK YAPILMADI)

Karar: SerpApi seçildi; SearchApi.io ileride kullanılabilecek alternatif. Aşağıdakiler şimdilik DEĞİŞTİRİLMEZ, yeni
sağlayıcı fabrikası ve sayfalama GELİŞTİRİLMEZ. SearchApi adaptörü eklenirken yapılacaklar:
1. Bayrak/anahtar kapısı `SERPAPI_API_KEY` ortam değişkenine bağlı: enjekte edilen sağlayıcı bile bu anahtar olmadan
   "kapalı" sayılır (`live-config.ts`, `live-service.ts`). Sağlayıcıya göre anahtar ve bayrak çözümü gerekir.
2. `runtimeFor` ortamdan yalnız SerpApi sağlayıcısı ve plan kapısı kurar; sağlayıcı fabrikası yok.
3. "Daha fazla satıcı" sayfalaması arayüzde yok (SearchApi'de `google_product_offers` sayfa 2, +1 kredi). Sayfa bilgisi
   opak `LiveResolveHandle` içinde taşınabilir; ancak sayfa başına kredi sayımı ve ayrı `api_usage` işlemi tasarlanmadı.
4. `LIVE_USAGE_MODEL_VERSION` sabiti SerpApi'ye özgü (`serpapi:google_shopping`); diğer sağlayıcılar `api_usage`ya
   kendi kimliğiyle yazar (`live-service.ts`).
5. Plan kapısı (`live-plan.ts`) SerpApi hesap ucuna ve ücretsiz plan kotasına göre; SearchApi'nin bakiye ucu için
   ayrı doğrulama gerekir. Hata kodu sözleşmesi (`invalid_request`, `rate_limited`) adaptörlerce sağlanmalıdır.
Zaten sağlayıcıdan bağımsız olanlar: `LiveProviderId` tipi (ikinci değer yalnız tip), eşleştirici, varyant denetimi,
yeterlilik/uygunluk/karar, bütçe, kilit, `api_usage`, hata kodu sınıflandırması (`code` alanı, `instanceof` yok).

### Katalog yeterliliği kalibrasyonu: ölçüm yöntemi ve izolasyon

- Yer: `live-calibration.integration.test.ts` (`ADEQUACY_CAPTURE_OUT` ayarlıysa), 306 ürünlük dondurulmuş katalog,
  `searchByIntent` (sohbetin katalog yolu), iki ayar (kapı: `SEARCH_RULES_MODE/QUALITY_V2/SOFT_TERMS=on`; varsayılan:
  hepsi kapalı), dört koşul (normal 51 sorgu, bütçe %25, bütçe tabanı, zorlanmış kesilme): 328 koşu.
- İzolasyon: bu iş için AYRI, geçici bir Docker konteyneri (`pgvector/pgvector:pg16`, yalnız `127.0.0.1:55433`,
  tek kullanımlık kimlik bilgileri) kuruldu, 140 migration uygulandı, ölçüm sonrası konteyner ve birimi silindi.
  `DATABASE_URL` ve `DATABASE_URL_OWNER` yalnız bu adrese çevrildi (süreç ortamında; `.env` değiştirilmedi); entegrasyon
  yapılandırmasının `assertIsolatedTestUrl` kapısı yalnız ana makine adına baktığı için (aynı makinedeki geliştirme
  veritabanı `localhost:5433` bu kapıdan geçerdi) ek olarak bağlantı adresleri açıkça doğrulandı. Geliştirme veritabanı
  (`arilla-pg-local`, 5433), üretim ve VPS'e bağlanılmadı. Benchmark verisi (`labeled-catalog.json`, baseline) değiştirilmedi.
- Doğruluk ölçüsü: aynı etiketli katalog (`labeled-catalog.json`) ve sorgu beklentisi (`label-queries.ts`). Bir
  sonuç kartı "gerçek uygun" sayılır: etiketi sorgunun beklenen rolüyle ve türüyle aynı, marka/dışlama şartı ve bütçe
  sağlanıyor. Gerçek durum: ≥3 uygun kart `adequate`, 1-2 `thin`, 0 `inadequate`. Yapay zekâ taslağı etiketler
  (`ai_preliminary`) insan onaylı değildir; mutlak değerler KANIT DEĞİL, önce/sonra karşılaştırması içindir (karar 0304).
  Ölçüm betikleri depoya girmedi (geçici analiz); yöntem bu bölümde.

### Sonuçlar (kapı ayarı; varsayılan ayarda tek fark: `fan-laptop` normal koşuda `thin` ve kesilmede `unknown` çıkar, canlı çağrı tetiklenmez)

Normal koşu (51 sorgu): kararın gerçek duruma uyumu 40/51 `adequate>adequate`; gerçek `inadequate` 4 sorgu (`phone-smart`,
`drill`, `scooter`, `stroller`), hiçbiri otomatik canlı aramayı tetiklemedi:

| Sorgu | Karar | Gerçek | Neden |
|---|---|---|---|
| phone-smart ("akıllı telefon") | thin | inadequate | katalogda 23 uygun telefon var ama arama tek sonuç döndürdü (robot süpürge): arama geri çağırma sorunu, yeterlilik sorunu değil |
| drill ("matkap") | adequate | inadequate | kural seti matkap türünü tanımıyor; matkap ucu fırçası/yedek parça ana ürün görünüyor |
| scooter | thin | inadequate | tür kural setinde yok |
| stroller ("bebek arabası") | thin | inadequate | sınıf doğrulanamıyor (`uncertain`, bilinçli karar C) |
| fan-laptop ("laptop fanı") | inadequate | adequate | `no_exact_match` (yedek parça sorgusu, `close` katman): GEREKSİZ canlı çağrı |
| shoelace | inadequate | thin | `no_exact_match`: GEREKSİZ canlı çağrı |

- **Otomatik canlı çağrı (yalnız `inadequate` iken):** normal koşuda 2 tetik, ikisi de gereksiz (kesinlik 0/2); gerçek
  `inadequate` 4 sorgudan 0'ı yakalandı (duyarlılık 0/4). Üç tanesi `thin` (tasarım gereği otomatik çağrı yok), biri
  `adequate` (matkap).
- Bütçe %25: 5 tetik, 3 doğru (kesinlik 0,60); gerçek `inadequate` 3'ün 3'ü yakalandı (duyarlılık 1,00). Gereksiz ikisi:
  `phone-smart` (6 uygun var) ve `perfume-men` (2).
- Bütçe tabanı (hiçbir ürüne uymayan alt sınır): 23 tetik, 23 doğru (kesinlik 1,00); gerçek `inadequate` 31'in 23'ü yakalandı
  (duyarlılık 0,74). Kaçan 8: `tv-bare`, `tv-smart`, `fryer` (aksesuar/parça "ana ürün" sayıldığı için `adequate`),
  `pc-laptop`, `pc-desktop`, `pc-bare`, `vac-bare`, `vac-robot` (`thin`).
- Kesilme: 2 sorgu `unknown`, hiçbirinde canlı çağrı yok (doğru: kesilme "yok" denmez).
- Çıkarım: **otomatik yönlendirme güvenilir DEĞİLDİR.** Normal sorgularda duyarlılık ve kesinlik sıfır; yalnız bütçenin
  hiçbir ürüne uymadığı durumda güvenilir. Sohbet entegrasyonunda otomatik tetik KAPALI, yalnız kullanıcı isteği
  (`user_request`) ile başlanmalıdır; eşik/kural ayarı yeni ölçümle ve onayla yapılmalıdır. Eşikler bu ölçümle
  DEĞİŞTİRİLMEDİ.

### Bilinen aksesuar türü ve ürün uygunluğu sorunları (katalog kural motoru DEĞİŞTİRİLMEDİ)

Ana ürün sorgularında dönen kartlarda, başlık düzeyinde (`assessTitleFit`):
- Aksesuar/parça kartı 67, bunların 34'ü ana ürün sayıldı: **sızıntı %50,7** (üst sınır testi ≤ %58). Gerçek ana ürün
  268 karttan 262'si korundu: **ana ürün geri çağırması %97,8**.
- Sızıntı yoğunlaştığı sorgular: telefon ailesi (5 sorguda 2'şer), `televizyon` (12'de 4), `smart tv` (8'de 2), `laptop`
  (2'de 1), `kadın omuz çantası` (3'te 3), `women shoulder bag` (2'de 2), `süpürge` / `robot süpürge` (3'te 2),
  `airfryer` (4'te 3), `matkap` (7'de 3), `elektrikli scooter` (4'te 2). Kulaklık ve klavyede sızıntı yok.
- Ana ürün kaybı: kulaklık (2 sorguda 1'er), parfüm (2'de 1'er), süpürge (2'de 1'er).
- Türkçe aksesuar ayrımı kural setinin tanıdığı türlere bağlı: tanınmayan türler (matkap, scooter, bebek arabası; tv, çanta,
  airfryer kısmen) ana ürün görünür; bu mevcut kural motorunun sınırıdır ve bu fazda DEĞİŞTİRİLMEDİ. Karakterizasyon
  testleri (`live-title-fit.test.ts`): "klavye switch" aşağı itilir; "Klavye Bilek Desteği" ana ürün görünür; matkap
  ucu seti ana ürün görünür.
- Aksesuar sızıntısı ve arama geri çağırma sorunu (`phone-smart`) katalog kural motorunun/arama kalitesinin konusudur;
  karar 0304 standardıyla (önce ölç, kapıyı geç, `regression` sorgusu ekle) ayrıca ele alınmalıdır.

### Sohbet entegrasyonuna geçmeden önce açık kalanlar

1. Otomatik yönlendirme kapalı kalmalı (yukarıdaki ölçüm); yalnız kullanıcı isteği (`user_request`).
2. Ticari kullanım hakları ve Google/mağaza verisi hukuki onayı (ADR "Hukuki açık noktalar") hâlâ açık.
3. Aksesuar sızıntısı için kural seti/arama kalitesi işi (ayrı karar).
4. Teknik borç listesi (yukarıda) SearchApi.io adaptörü eklenirken ele alınacak.

## Faz C-2: sohbet entegrasyonu (2026-12-18, taslak; uygulandı, bayraklar KAPALI)

**Kapsam:** kullanıcı sohbette AÇIKÇA internetten ürün araması isterse ("internette de ara", "başka mağazalarda bak")
SerpApi hattı çalışır. Otomatik tetikleme YOKTUR (Faz C-1 ölçümü: otomatik yönlendirme güvenilir değil). Gemini
davranışı ve katalog akışı değişmedi; bu tur model çağrısı yapmaz (kural 1 etkilenmez).

### Akış (mevcut `link` turu deseninin aynısı)
1. `service.ts` `processPendingTurn`: `CHAT_LIVE_SEARCH=on` ise ve son kullanıcı mesajı açık talepse (`asksLiveProductSearch`:
   yer sözü + arama fiili, yorum/inceleme niyeti OLMAMALI), model çağrılmadan `planLiveTurn` çalışır. Aksi halde null ve
   normal akış (Gemini yorumlayıcı) aynen sürer.
2. Bağlam: sohbetin güncel `SearchIntent`i (`intentSearchText` + `priceMin/priceMax`). Bağlam yoksa dürüstçe sorar
   (`no_context`; sağlayıcı ve kredi yok).
3. Yeniden kullanılan altyapı: `decideLiveSearch` (`user_request`, aynı istek tekrarı, sohbet başına 3 arama tavanı),
   `searchLive` (bayrak, plan kapısı, kredi bütçesi, tek-uçuş kilidi, `api_usage`), `fitLiveProducts` (tür, aksesuar,
   bütçe), `matchLiveOffer` + varyant denetimi (tıklamada). Yeni kural, yeni kota ya da ikinci orkestrasyon yazılmadı.
4. Sonuç: asistan `notice` mesajı, `payload.live` yalnız durum + opak referans (`lr_…`) + sayılar (≤ 4096 B, içerik yok).
   Yeni mesaj türü ve migration YOK.
5. Kartlar kısa ömürlü OTURUM deposundan (Redis, sohbete bağlı anahtar, TTL 30 dk varsayılan, en çok 1 saat) okunur;
   süre dolunca "süresi doldu" gösterilir, yeniden arama kullanıcı kararıdır.
6. Mağaza bağlantısı tıklama anında çözülür (`resolveLiveChatLink`, +1 kredi, ürün başına bir kez; ikinci tıklama depodan).
   Referans yalnız bu sohbetin anahtarıyla bulunur (başka sohbet/kullanıcı çözemez). Çözümleme sonucu: güncel fiyat ve
   fark, kampanya, stok yok, rengi farklı / elenen teklif sayıları, etiketli diğer satıcılar.
7. Dürüst durumlar: kapalı, kota/plan, saatlik/günlük sınır, meşgul, sağlayıcı hatası, boş sonuç, depo erişilemez: her biri
   ayrı Türkçe metin; sahte başarı yok, katalog sonuçlarına devam edilebileceği söylenir.

### Kimlik, kaynak ve veri sözleşmesi
- Harici ürün `lr_…` referansıdır (`liveChatRef`: sohbet + sağlayıcı ürün kimliği); katalog `productId` (sayı) ile karışmaz.
  `LiveChatCard.source = "live_web"`, `priceTrust = "listed"` (mağaza sayfasında doğrulanmış DEĞİL). Arayüzde ayrı "İnternetten"
  etiketi ve not vardır; harici ürün katalog snapshot'ına, `/git/` yoluna ya da sayısal kimlik isteyen aksiyonlara girmez
  (`parseChatAction` `compare`/`similar_to` yalnız sayı kabul eder; testle kilitli).
- `LiveProductEvidence` (danışman/karşılaştırma için kanıt sözleşmesi) tanımlı ve testli; TÜKETİCİSİ YOK.
  `LIVE_CHAT_CAPABILITIES`: `compare=false`, `similar=false`, `advisor=false` (arayüz bu eylemleri göstermez). Karşılaştırma
  ve danışman henüz çalışmıyor; çalışıyormuş gibi sunulmaz.
- Görsel gösterimi yok (karar 0322 madde 9: ayrı izin bayrakları, bu aşamada kapalı).
- Analitik olayı eklenmedi (kural 13: `docs/events.md`'de tanımsız olay gönderilmez).

### KARAR BEKLEYENLER (kuralları kendiliğimizden gevşetmedik; bayraklar bu yüzden kapalı)
1. **Mağaza bağlantısı ve kural 8.** Her dış çıkış `click` kaydı üretir; `click.offer_id NOT NULL REFERENCES offer(id)` ve
   harici teklifin `offer` satırı yoktur. Karar 0102 istisnası yalnız Google Search grounding bağlantılarını kapsar
   (şartları gereği izlenemez); SerpApi mağaza bağlantıları bu istisnaya GİRMEZ. Seçenekler: (a) harici çıkış için ayrı
   kayıt tablosu/kolon (şema + migration; `click` ile eşit izlenebilirlik), (b) istisnanın bu sağlayıcı için açıkça
   genişletilmesi (CLAUDE.md kural 8 metni değişir), (c) bağlantı hiç verilmez, yalnız mağaza adı ve fiyat. Şu an
   `CHAT_LIVE_OUTBOUND` KAPALI: çözümleme çağrısı yapılmaz ve bağlantı verilmez (kredi harcanmaz). Arayüzde dış bağlantı
   `rel="nofollow noopener sponsored"` ile çizilir; yalnız sunucu `url` verirse.
2. **Oturum deposu ve "kaydedilmez/önbelleğe alınmaz" (kural 3 istisnası, karar 0102, madde 10).** Aynı sohbette sonuçların
   yeniden kullanımı ve tıklama anı çözümleme için başlık, fiyat ve çözümleme tutamacı kısa ömürlü Redis kaydında tutulur
   (veritabanında DEĞİL). Bu bir önbellektir; 0102 Gemini sonuçları için "önbelleğe alınmaz" der. Onay gerekir: TTL üst
   sınırı (1 saat), sohbet silinince temizlik (şu an yalnız TTL), hesap silme, Google/SerpApi şartlarında oturum önbelleği
   izni. Onay yoksa alternatif: sonuç hiç saklanmaz, her görüntülemede yeni arama (kredi harcar) ve tıklamada çözümleme
   yapılamaz.
3. **Ticari kullanım hakları** (bu ADR "Hukuki açık noktalar") hâlâ doğrulanmadı; üretimde `LIVE_SHOPPING_LEGAL_APPROVED` olmadan
   açılmaz ve bu çalışma onay verilmiş gibi davranmaz.
4. **CHAT_RESEARCH (0273/0275) ile kesişim.** `asksExternalInfo` "internet" sözcüğünü de araştırma sayar. Canlı dal modelden
   ÖNCE çalışır ve yalnız "internette ara/bak" + yorum/inceleme niyeti OLMAYAN mesajı alır; "internette yorumlarına bak"
   araştırmada kalır. İkisi aynı anda açılırsa öncelik budur; kullanıcı davranışıyla gerçek sohbette doğrulanmalıdır.
5. **CLAUDE.md** kural 1 listesine bu akış eklenmedi (model çağrısı değildir). Kural 8 ve 3 metinleri 1. ve 2. kararlara göre
   güncellenmeden bayrak açılmamalıdır.

### Sınırlar ve bilinen eksikler
- Niyet çıkarımı yok: ürün ve filtre yalnız sohbetin önceki turlarından gelir. "internette X ara" (yeni ürün) bağlam yokken
  `no_context` verir; yeni ürünün canlı aranması için önce yorumlayıcıya gönderilmesi gerekir (gerçek sohbet E2E'de değerlendirilecek).
- Harici ürünlerde katalog öznitelik/yorum özeti, karşılaştırma, benzerleri ve danışman yok.
- Aksesuar sızıntısı (Faz C-1: %50,7) harici kartlara da yansır; `note` alanı belirsiz ve aksesuar olabilecek ürünleri etiketler.
- Sayfalama ("daha fazla satıcı") ve SearchApi.io teknik borçları değişmedi.

### Faz C-2b: mesajın kendisinden ürün ve bütçe (2026-12-18)

- `parseLiveRequestText` (`chat/live-chat.ts`, saf, model yok): mesajdan yer sözü, arama fiili ve dolgu sözcükleri ayıklanır;
  bütçe mevcut `extractPricePatterns` ile alınır. "İnternette iPhone 17 ara" -> ürün `iphone 17`; "İnternetten 3000 TL altı
  kulaklık araştır" -> ürün `kulaklık`, bütçe ≤ 3000 TL; "internette de ara" -> ürün yok (bağlam kullanılır).
- Mesajda YENİ ürün varsa önceki sohbet ürünü ve bütçesi KULLANILMAZ (testli). Ürün yoksa sohbetin güncel niyeti kullanılır;
  yalnız renk niteleyicisi ("internette siyah olanı ara") bağlamı daraltır, yeni ürün sayılmaz.
- İlk mesajda canlı arama bağlam gerektirmez. Normal mesajlar (ör. "iphone 17") katalog akışında kalır.
- Bilinen sınır: ürün adı olabilecek sözcüklerin bir kısmı ("su", "et") bilerek ayıklanmaz; kenar durumlar gerçek sohbet E2E'de
  izlenmelidir. Canlı aramadan sonra gelen takip mesajları (ör. "siyah olsun") katalog yorumlayıcısına gider; canlı aramanın
  kendi niyet durumu (`currentSearchIntent`) güncellenmez.
- Tıklama kaydı ve oturum saklama için karar önerisi: `0323-harici-tiklama-kaydi-ve-oturum-saklama.md` (ÖNERİ, kabul edilmedi).

### Faz C-2c: kayıtlı mağaza çıkışı ve geçici veri yönetimi (2026-12-19)

- Karar 0323'in teknik yaklaşımı uygulandı (ayrıntı 0323 "Uygulama"). `LiveLinkResult.url` kaldırıldı; sonuç yalnız `goPath`
  (`/git/x/...`) taşır, mağaza adresi tarayıcıya hiç gitmez. Çıkış `external_click` yazmadan yönlendirmez.
- Karar bekleyenler 1-2 (tıklama kaydı, oturum saklama) TEKNİK olarak karara bağlandı; **3. madde (ticari kullanım hakları) ve
  hukuki onay HÂLÂ AÇIK**. Teknik onay hukuki onay değildir; `CHAT_LIVE_OUTBOUND`, `CHAT_LIVE_SEARCH` ve `LIVE_SHOPPING_*` üretimde
  kapalıdır.
- Mevcut teknik borçlar (SearchApi.io bağımlılıkları, sayfalama) ve AI karşılaştırma/danışmanlık geliştirmesi aynen sürer.

### Faz C-3: harici ürünlerde takip, karşılaştırma ve danışman (2026-12-19)
Ayrıntı: `0324-harici-urunlerde-takip-karsilastirma-danisman.md`. Takip ("ilk ikisini karşılaştır", süzgeç, fiyat özeti) modelsiz ve
sağlayıcısız çalışır; kimlikler ayrı; süre dolunca eski sonuç kullanılmaz. Yapay zekâ değerlendirmesi kodda var ama bayrak kapalı ve
akışa bağlı değil. Yayın öncesi liste: `docs/prerelease-live-shopping.md`.


## Ek (2026-12-22): gerçek sohbet E2E bulguları

Gerçek Gemini + SerpApi ile yapılan ilk sohbet E2E'si üç sorun gösterdi; üçü de bu ekle kapatıldı. Katalog araması değişmedi.

1. **Süre sınırı.** Tek 8 sn sınırı, süreçteki ilk dış `fetch`'te (soğuk TLS bağlantısı; Windows geliştirme ortamında Node 1-8 sn, aynı sunucuya `curl` 0,24 sn) iki gerçek çağrıyı kesti. SerpApi'nin kendi süresi 0,5-3 sn'dir. İşlem başına sınırlar: arama 12 sn, ürün çözümleme 15 sn, hesap kontrolü 10 sn. Zaman aşımında İSTEK YENİDEN DENENMEZ (kredi zaten sayılır, çift harcama yok). Tek-uçuş kilidi (`LIVE_FLIGHT_TTL_MS`, 20 sn) en uzun sınırdan uzun kalır; test kilitler.
2. **Türkçe ayrıştırma.** `iPhone 15'i internette de ara` → ürün `iphone 15` (önceki: `iphone 15 i`). Yalnız Türkçe çekim ekleri atılır; `L'Oréal`, `Levi's` gibi marka yazımları bozulmaz.
3. **Model/nesil/varyant** (`live-model-fit.ts`; yalnız canlı yol). Sorgu numaralı bir aileyi (iPhone, Galaxy S/A/Z, Pixel, Redmi Note) ve nesli söylüyorsa ana sonuçta yalnız aynı nesil ve aynı varyant (baz / Plus / Pro / Pro Max / Ultra ...) görünür. Farklı nesil ya da varyant ELENMEZ: `alternative` kararıyla oturumda ayrı tutulur, ana mesaj sayıyı söyler, kullanıcı "alternatif modelleri göster" derse sağlayıcıya GİDİLMEDEN oturumdan gösterilir (karar 0324 takip akışı). Bütçe sert filtre olarak kalır. Başlık model söylemiyorsa ya da sorgu model söylemiyorsa kısıtlama yoktur. Yalnız alternatif bulunan arama aynı istekte ikinci krediyi harcamaz.

Bilinen sınır: başlığı yalnız "17 Pro Max" gibi aile adı içermiyorsa model doğrulanamaz ve kısıtlanmaz (`unknown`).

## Ek (2026-12-24): ikinci gerçek E2E, üretime hazırlık

Numara notu: `origin/main` 0321'i (erken erişim sayfasının kaldırılması) aldı; bu çalışma 0322-0324 numaralarına taşındı. Migration
0157 (`external_click`) `origin/main` son = 0156 üzerine boştur.

İkinci gerçek sohbet E2E'si (yalıtık Postgres/Redis, gerçek SerpApi, Gemini YOK; izole tarayıcı profili) beş bulgu verdi; hepsi kapatıldı:

1. **Kart ile yönlendirme aynı teklif.** Kart fiyatı en düşük fiyatlı teklifin fiyatıydı ama mağaza listesi sağlayıcı sırasındaydı; yönlendirme
   ise (doğru biçimde) en düşük fiyatlı teklifin mağazasına gidiyordu ("Getmobil, idefix..." yazan kartta Myrefurbished açıldı). Kart artık
   mağazaları fiyata göre artan sıralar, fiyatı veren mağazayı (`priceSeller`) açıkça yazar ("₺25.626 · Myrefurbished fiyatı · listedeki fiyat")
   ve `resolveLiveChatLink` aynı teklifi çözer (testle kilitli).
2. **Tekrar tıklama ve yenileme.** Çıkış jetonu tek kullanımlıktır (karar 0323: tüketilince 410 "süresi doldu"). Çözümlenmiş teklifler
   oturum kaydında (≤ 30 dk) tutulduğundan "Mağaza bağlantısını getir" yeniden basıldığında ya da sayfa yenilendikten sonra sağlayıcıya
   GİDİLMEDEN, kredi ve `api_usage` olmadan YENİ jeton üretilir. Arayüz, bir bağlantı tıklandıktan sonra aynı önbellekten sessizce yeni
   jeton alır; bağlantı ölü kalmaz. Her çıkış kendi `external_click` satırını yazar.
3. **Yenilenmiş / ikinci el etiketi** (`live-condition.ts`). Başlık ("Yenilenmiş", "İkinci El"), sağlayıcının `second_hand_condition` alanı,
   mağaza sayfası ayrıntıları ve yenilenmiş cihaz satan mağaza adları ("Myrefurbished") kartta ve bağlantı sonucunda açıkça etiketlenir.
   Etiket bir UYARIDIR, eleme değildir; hiçbir işaret yoksa etiket verilmez ve "yeni ürün" iddiası da yapılmaz.
4. **Aksesuar sızıntısı.** Gerçek görünümde "Iphone 15 Plus" ₺529 (başlığı cihaz gibi, aslında büyük olasılıkla kılıf) alternatiflerde çıktı.
   Başlıktan ayırt edilemediği için YALNIZ fiyat aykırılığıyla yakalanır (`live-fit.ts`, `price_outlier_low`): model numaralı ve aksesuar
   OLMAYAN sorguda, havuzda en az 4 fiyatlı ürün varken, en düşük teklifi havuz medyanının %15'inin altında kalan ürün `demoted` olur
   (ELENMEZ; ana ürünlerin altında "aksesuarı olabilir" notuyla görünür). Aksesuar sorgusunda ("iphone 15 kılıf"), model numarasız geniş
   kategoride ve küçük havuzda çalışmaz. Yenilenmiş cihaz (~%40 ucuz) aykırı sayılmaz (testle kilitli). Bilinen sınır: aksesuar fiyatı
   medyanın %15'inin üstündeyse (pahalı kılıf) yakalanmaz; başlık kuralları (karar 0225/0265) yine geçerlidir.
5. **Kullanıcı izin listesi: `CHAT_LIVE_USERS`** (karar 0302'deki `CHAT_ADVISOR_USERS` deseni). Bayrak (`CHAT_LIVE_SEARCH`) tek başına kimseye
   açmaz: liste boş/tanımsızsa canlı arama, takip, bağlantı çözümleme ve `/git/x` çıkışı kapalıdır (fail-closed; sağlayıcıya gidilmez).
   İlk canlı test yalnız yetkili ekip hesaplarının kimlikleriyle açılır; `*` (herkes) yalnız ekip pilotu ve hukuki onaydan sonra, ayrı
   onayla kullanılır.

Üretimde mevcut kapılar GEVŞETİLMEDİ: `LIVE_SHOPPING_ENABLED`, `SERPAPI_API_KEY`, üretimde `LIVE_SHOPPING_LEGAL_APPROVED`, plan kapısı
(yalnız `Free Plan`), kredi tavanları (aylık 200, saatlik 40; ortam yalnız düşürür), kişi limitleri, `CHAT_LIVE_OUTBOUND`.

### Açık engeller (bu PR bunları KAPATMAZ)

- **Ticari kullanım hakları:** SerpApi, Google ve mağaza şartlarında ticari gösterim, ≤ 30 dk oturum önbelleği ve bağlantı yönlendirme
  için yazılı onay yoktur. Bu onay olmadan üretimde açılmaz (`LIVE_SHOPPING_LEGAL_APPROVED`).
- **KVKK:** `external_click` (kullanıcı kimliği, mağaza ana makinesi, fiyat; hesap silinince kimliksizleşir ama satır kalır), ≤ 30 dk
  geçici sohbet verisi ve saklama süresi kararı `docs/kvkk.md` ve gizlilik metnine henüz işlenmedi.
- **Ödeme yöntemi:** SerpApi panelinde ödeme yönteminin tanımlı OLMADIĞI elle teyit edilmedi (otomatik ücretli geçiş kodda yoktur).
- **Maliyet:** `LLM_COST_TRY_PER_USD` tanımsız olduğu için Gemini çağrılarının `cost_micros` değeri 0 ("fiyatlanmamış") yazılır; gerçek sıfır
  değildir. SerpApi için ücretsiz planda artımlı maliyet 0 kabul edilir.

## Ek (2026-12-24, ikinci): üretim etkinleştirme hazırlığı

- **Gemini maliyet kuru:** `LLM_COST_TRY_PER_USD` tanımsızdı ve gerçek E2E'deki Gemini satırları `cost_micros=0` ("fiyatlanmamış") yazıldı. Mevcut kur altyapısı
  (`fx_rate`, TCMB doviz satış, tarihli, ekleme-yalnız; karar 0113) kullanıldı: `llm/cost-fx.ts` en güncel USD kurunu sunucu açılışında (`instrumentation.ts`) ve
  30 dk'da bir okur. Öncelik: (1) `LLM_COST_TRY_PER_USD` (açık yönetici değeri), (2) veritabanındaki TCMB kuru (en çok 4 gün eski), (3) yoksa yine "fiyatlanmamış"
  (kur uydurulmaz, sabit kur yok). Geçmiş satırlar yeniden fiyatlanmaz.
- **SerpApi koşulları** (resmî sayfalar, 2026-12-24) ve hukukçuya sorular: `docs/legal-review/serpapi-canli-alisveris-taslak.md`. Özet: ticari gösterim, müşteri tarafı önbellek ve AI
  kullanımı için ne izin ne yasak yazılı; Free planda U.S. Legal Shield yok; arama verisi SerpApi'de 31 gün; ZeroTrace Free'de yok; kota dolunca Free plan davranışı belirsiz
  (panelde "Automatic Early Renewal" ve ödeme yöntemi elle kapalı doğrulanmalı).
- **Aydınlatma:** `live-shopping-disclosure.tsx` yalnız `LIVE_SHOPPING_LEGAL_APPROVED=true` iken görünür; saklama süresi için sayı yazmaz.
- **`external_click` saklama süresi:** karar gerekir (öneri 12 ay) ve silme işi uygulanmalıdır (migration + günlük iş); bu çalışmada yapılmadı.
- **Etkinleştirme ve geri alma:** `docs/ops.md` "Canlı internet ürün araması". Kredi tavanları kodda: aylık 200, günlük 20, saatlik 40; kullanıcı limitleri değişmedi.
