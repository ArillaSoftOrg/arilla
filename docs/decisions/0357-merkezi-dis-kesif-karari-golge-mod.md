# 0357: Merkezi dış keşif kararı: gölge mod ve çevrimdışı kalibrasyon

Durum: kabul. İki bayrak, ikisi de varsayılan KAPALI: gölge mod (`CHAT_EXTERNAL_SHADOW`, yalnız log) ve dar kapsamlı
otomatik Google Shopping (`CHAT_EXTERNAL_AUTO`, aşağıda "Otomatik Shopping"). Bayraklar kapalıyken üretimde HİÇBİR davranış
değişmez. Genel "katalog yetersiz" tetiği bu kararla AÇILMAZ.

## Karar

Katalog, Google Shopping (SerpApi) ve Gemini grounding tek bir saf karar fonksiyonuyla yönetilecek
(`packages/core/src/external-discovery/`). Bu aşamada fonksiyon yalnız GÖLGE modda hesaplanır ve loglanır:

- **Roller.** Ürün bulma ihtiyacında Google Shopping önceliklidir. Gemini grounding yorum, inceleme ve bilgi
  araştırması içindir; ürün bulmada yalnız Shopping kullanılamıyorsa ve politika izin veriyorsa yedektir. Bir turda tek
  sağlayıcı seçilir (çift ücretli arama yok).
- **Benzer ürün başarı değildir.** Katalogda benzer ürün bulunması istenen kimliğin bulunduğu anlamına gelmez
  (`identity.ts`): istenen kimlik (fotoğrafta güvenle okunan marka+model, metinde model kodu, linkte çözümlenmiş
  kaynak) katalogda aynı model olarak bulunmadıkça "kimlik kaçırma" sayılır. Aksesuar, başka hat/kapasite, başka
  model ve başka marka kimliği DOĞRULAMAZ. Varyant ve aksesuar denetimi harici ürünlerde zaten kullanılan saf
  modüllerdir (`live-variant.ts`, `live-title-fit.ts`); kategoriye özel kural yoktur.
- **Açık internet talebi bozulmaz.** Açık talepte karar, mevcut koruma sırasıyla (`decideLiveSearch`: erişilemez >
  aynı istek yapıldı > sohbet tavanı) birebir aynıdır; otomatik kota ve politika ona dokunmaz (testle kilitli).
- **Tetikleyiciler (otomatik aday).** Kimlik kaçırma > bütçeye uyan ürün yok. Genel "katalog yetersiz" tetiği (C-1)
  güvenilir bulunmadığı için varsayılan KAPALI; yalnız "olsaydı" olarak raporlanır (`broadWouldTrigger`).
  Kesilmiş (`unknown`) katalog aramasında kimlik kaçırma iddia edilmez (karar 0206/0226 ilkesi).
- **Gölge kaydı.** `CHAT_EXTERNAL_SHADOW=on` + `CHAT_EXTERNAL_SHADOW_USERS` (varsayılan kapalı; `*` = herkes). Tek log
  satırı `[sohbet] external-shadow`: yalnız türler, sayılar ve sabit kodlar; sorgu, başlık, marka, model, link ya da
  kullanıcı kimliği YOK (testle doğrulanır). Aynı sohbet mesajı için tek kayıt (Redis `SET NX`, 24 sa; Redis yoksa
  kayıt yazılmaz). Sağlayıcı, ağ, model ve DB yazımı yoktur; hata çağıranı etkilemez.
- **Kapsam.** Metin ve fotoğraf: `chat-results.tsx` (katalog sonucu bu istekte hesaplandıysa); link: `chat-link-results.tsx`
  (kimlik kanıtı çözümleme listelerinden, karar 0035). Mevcut yönlendirme, grounding ve Shopping akışları değişmedi.

## Çevrimdışı ölçümler (güncel main, kayıtlı veri; DB'li C-1 koşusu YENİDEN KOŞTURULAMADI)

Veri: dondurulmuş 51 sorgu, 306 ürünlük katalog, `ai_preliminary` etiketler; kartlar `exact` varsayılır (alt sınır).
`calibration.test.ts`:

| Ölçüm | Sonuç |
|---|---|
| Normal koşu (gerçek > karar) | yeterli>yeterli 41, yetersiz>ince 3, ince>yeterli 2, ince>ince 4, yetersiz>yeterli 1 |
| Sağlıklı sorguda sahte "yetersiz" | 0 (kredi israfı yok) |
| Genel (C-1) tetik | 0 ateşleme; gerçek yetersiz 4 sorgudan (phone-smart, drill, scooter, stroller) 0'ı yakalandı |
| İyimser hatalar (gerçek ince/yetersiz ama "yeterli") | battery-11, drill, shoelace |
| Bütçe %25 | TP 4, FP 0, FN 7, TN 36 (kesinlik 1,00; duyarlılık 0,36) |
| Bütçe tabanı | 50/51 ateşler; kaçan: stroller (belirsiz ürün, karar C) |
| Kimlik senaryoları | 36 senaryo, ≥12 ürün ailesi, üç kaynak; bulunan kimlik tetiklemez, benzer/aksesuar/varyant çelişkisi tetikler |

Çıkarımlar:
- C-1'in "genel tetik güvenilir değil" sonucu bugünkü kodla da geçerli. Tetik eşiğini ayarlamak yerine nedenleri
  (arama geri çağırma, kural setinin tanımadığı türler) giderilmeli; politika bu yüzden kapalı.
- C-1'in 51 sorgusunda model düzeyi sorgu YOKTUR (kimlik tetiği bu kümeyle ölçülemez); bu boşluk kimlik senaryolarıyla
  kapatıldı. Senaryo başlıkları sentetiktir; gerçek katalog üzerinde doğrulanmadı.
- Bütçe %25 duyarlılığı C-1'in DB'li sonucundan (1,00) düşüktür: kayıtlı veri `tier`/`relaxed` taşımaz, bu yüzden
  doğrudan karşılaştırılamaz.

## Bilinen sınırlar (bu karar çözmez)

- Metinde sade sayılı model adı ("iphone 15") yalnız marka biliniyorsa kimlik sayılır; marka yoksa görülmez.
- Aksesuar sözlüğü sınırlı ("Tuş Kapağı" tanınmaz); tanınmayan aksesuar başlığı "exact" görünür.
- `chat/image-identity.ts` `identityWords` Türkçe harfleri bölüyor ("kişilik" → "ki","ilik"). Bu modülde kullanılmaz;
  0340'ın tam ürün kademesi aynı sorunu taşır (düzeltme bu karar kapsamında DEĞİL).
- Fotoğraf: `image_identity` (marka, model, güven) saklanmıyor; `exactQuery` yoksa nedeninin "düşük güven" mi "model
  yazmadı" mı olduğu ayırt edilemez.
- Gölge modda kredi, kota ve sohbet tavanı DEĞERLENDİRİLMEZ (`guardsEvaluated: false`); bunun için sağlayıcı
  katmanına salt okunur bir sayaç arayüzü gerekir (`isolation.test.ts` sağlayıcı/kota modüllerinin içe aktarılmasını yasaklar).

## Reddedilenler

- Otomatik aramayı bu aşamada açmak: ölçüm kayıtlı veriyle sınırlı, DB'li yeniden koşu ve gerçek gölge verisi yok.
- Genel "katalog yetersiz" tetiğini açmak: C-1 ölçümü güvenilmez buldu; bugünkü kayıtlı veri de aynısını gösteriyor.
- Kimlik için kategoriye özel kural ya da kelime listesi: model işareti (harf+rakam), varyant ve aksesuar denetimi genel.
- Gölge kaydına sorgu/başlık eklemek: karar 0323 ve CLAUDE.md kural 3.

## Otomatik Shopping (`CHAT_EXTERNAL_AUTO`)

Kullanıcı "internette ara" demeden, YALNIZ şu durumlarda Google Shopping aranır (aynı ortak karar: `evaluate.ts`):
(1) istenen ürün güvenilir biçimde tanımlandı (fotoğrafta YÜKSEK güvenli marka+model, metinde model kodu, linkte
çözümlenmiş kaynak) ama katalogda aynı model olarak bulunamadı (yalnız benzer/aksesuar/başka varyant var); (2) bütçeye uyan
ürün hiç yok. Genel "katalog yetersiz" tetiği KAPALI (C-1: güvenilir değil).

- **Bayrak:** `CHAT_EXTERNAL_AUTO=on` + `CHAT_EXTERNAL_AUTO_USERS` (`*` = herkes; varsayılan kapalı) ve mevcut canlı
  alışveriş kapılarının tümü (`CHAT_LIVE_SEARCH`, `CHAT_LIVE_USERS`, `LIVE_SHOPPING_ENABLED`, hukuki onay).
- **Güven:** düşük/orta güvenli fotoğraf kimliği kesin ürün kimliği sayılmaz (`exactQuery` zaten yalnız yüksek güvende
  üretilir; güven düzeyi ayrıca `turn.imageIdentity` olarak saklanır: marka/model metni yok).
- **Çift çağrı yok:** (a) sonuç sayfası yenilenince/yeniden denenince yeni çağrı yok: mesaj başına kilit + ≤ 30 dk kayıtlı
  sonuç; (b) aynı sohbette aynı istek tekrar aranmaz (`liveSearchRequestKey`); (c) hesapta otomatik Shopping açıkken
  ürün bulma için her turda koşan Gemini grounding ürün bölümü BAŞLATILMAZ (tek sağlayıcı). Shopping kapalı hesaplarda
  grounding bugünkü gibi sürer. Gemini grounding'in yorum/inceleme/bilgi görevleri ve araştırma servisleri değişmedi.
- **Açık talep korunur:** açık talep mevcut canlı arama turundan geçer (`planLiveTurn`), bu yol ona dokunmaz; ortak karar
  fonksiyonu açık talepte `decideLiveSearch` ile aynı sıralamayı verir (testli).
- **Kredi:** asıl koruma zinciri aynen çalışır (`searchLive` -> `runGuarded`: tek-uçuş kilidi, aylık 200/günlük 20/saatlik 40,
  kişi limitleri, plan kapısı, `api_usage`). Üstüne otomatik alt kota: sistem ay 60, sistem gün 6, kişi gün 2, sohbet 2.
  Env yalnız DÜŞÜRÜR; kalan 140 aylık ve 14 günlük kredi açık talebe aittir. Sağlayıcıya gidilmediyse alt kota iade edilir.
  Kota/Redis okunamazsa Shopping ÇAĞRILMAZ ve katalog sonucu gösterilir.
- **Gösterim:** katalog sonucunun altında ayrı blok: "Aradığın ürünün internetteki karşılıkları" (başlığı kimlikle
  eşleşenler) ve "Benzer ürünler". Kartlar, mağaza bağlantısı çözümleme (+1 kredi, tıklamada) ve tıklama kaydı mevcut canlı
  kart bileşenindendir. Sonuç veritabanına YAZILMAZ (karar 0323).
- **Log:** `[sohbet] external-auto` yalnız sabit kod ve sayı içerir (sorgu/başlık yok).

Yeni genel kurallar (kategoriden bağımsız): Türkçe harfler sözcüğü bölmez (`identityWords` düzeltildi: 0340 tam ürün
kademesi de etkilenir); renk sözcüğü kimlik çekirdeğinden çıkarılıp varyant olarak denetlenir; sade sayılı model
("iphone 15") öndeki sözcükle birlikte kimliktir; başlığın tamamında aksesuar/parça işareti varsa (paket/hediye işareti
yoksa) başka ürün sayılır; kapasite belirtilmemişse her kapasite aynı modeldir, belirtilmişse farklı kapasite benzerdir.

## Ek (30 Aralık canlı fotoğraf testi): çok ürünlü kimlik, araştırma durumu, sıralama

Canlı testte Gemini `exactQuery` olarak "Logitech MX Keys Mini ve MX Anywhere 3" üretti; birleşik ad hiçbir başlıkla
tam eşleşmediği için gelen tüm sonuçlar "benzer" sayıldı.

- **Çok ürünlü kimlik (genel kural):** `splitProductNames` bir ad satırını ayrı ürün adlarına böler ("ve", "and", "ile",
  " & ", " + ", " / ", ";", ","). BÖLMEZ: parçalardan biri ürün adı gibi görünmüyorsa, hiçbir parçada rakamlı model işareti
  yoksa ya da parça yalnız ölçüdür ("Çay ve Kahve Seti", "Black & Decker BDCDD12", "iPhone 15, 128 GB"). Marka ortaksa
  ikinci ada de verilir. En çok 2 ürün. `exactQuery` İLK üründür (0340 tam ürün kademesi tek ürün bekler); tüm adlar
  `turn.imageIdentity.targets` içinde saklanır (`exactQuery` ile aynı nitelikte metin).
- **Eşleştirme ve arama:** her ürün ayrı değerlendirilir; katalogda bulunamayan HER ürün ayrı aranır (ayrı istek anahtarı,
  ayrı otomatik kota); birleşik sorgu kurulmaz. Kota yalnız birine yetiyorsa ilki aranır, kalanı aranmaz. Yenileme yeni çağrı
  üretmez. Metin/linkte birden çok model ("k380 ve k480", her parçada rakamlı işaret şartı) belirsiz sayılır, otomatik arama
  yapılmaz (`multiple_targets`).
- **Araştırma durumu:** `catalogInstead` metni araştırma (kaynaklı inceleme) başarısızlığını anlatır, ürün aramasını değil.
  "İnternet araştırmasını tamamlayamadım" → "Kaynaklı araştırmayı tamamlayamadım". Otomatik Shopping sonuç verdiyse not
  "…katalogdaki ve internet aramasındaki ürünleri gösteriyorum" olur (`introWhenWeb`).
- **Sıralama ve danışman:** internette aranan ürünün TAM karşılığı bulunduysa blok katalog ızgarasının ÜSTÜNE alınır
  (yakın katalog sonuçlarının altında kaybolmaz); bulunmadıysa altta kalır. Danışmanın "model bulunamadı" cümlesi artık
  yalnız listeyle ilgilidir ("bu listedeki başlıklarda"); web sonucuna bağlı bir iddia kaydedilmez (danışman çıktısı kalıcıdır,
  web sonucu ≤ 30 dk). Canlı kartlar danışmana verilmez (0324 sınırı değişmedi).

- **Son kontroller:** "Kaynaklı araştırmayı tamamlayamadım" notu yalnız gerçekten başlamış ve metin yayımlayamadan
  başarısız olan koşuda gösterilir (`researchNoteKind`). `skipped`, `cancelled`, hiç başlamayan (`not_configured`,
  `expired`) koşuda uyarı yoktur; günlük sınır (`budget`) kendi sınır metniyle söylenir. Ürün SETİ/paketi ("combo", "set",
  "bundle", "kit", "takım", "paket") ayrı ürünlere bölünmez; tek kimliktir. Ayrı ürünlerin eşleştirilmesi ile set eşleştirmesi
  karışmaz. İnternette birebir eşleşme bulunduysa blok katalogdaki benzerlerin üstünde sunulur.

## Ek (30 Aralık canlı kabul testi): "bulundu" yalnız doğrulanmış ana ürünle

Canlı metin turunda ("Logitech MX Anywhere 3 mouse") katalogdaki 29 ürünün TAMAMI aksesuar/uyumlu parçaydı; gölge kayıt
yine de `exact: 8, identity.found: true, catalog: thin` dedi ve otomatik Shopping hiç çağrılmadı. Kayıtlı başlıklarla
yeniden üretildi (`identity-recorded.test.ts`); sekiz "exact"ın tamamı pil/parça ilanıydı.

- **Kök neden 1, bitişiklik:** metin kimliği "anywhere"+"3" çekirdeğine iniyordu ve iki sözcüğün başlıkta HERHANGİ bir yerde
  geçmesi yetiyordu ("MX Anywhere 2 ... Master 3"). Sade sayılı model işareti artık kendi sözcüğüyle bitişik ve aynı sırada
  bulunmak zorundadır (`WantedIdentity.phrases`); sözcükler var ama birim bitişik değilse hüküm `similar`dır.
- **Kök neden 2, uyumluluk işareti:** parça adı sözlüğü ("battery", "dock", "switch" yok) her yeni parça türünü kaçırıyordu.
  Sözlük genişletilmedi (başka yüzeyleri etkiler); yapı işareti eklendi: model, "for / için / uyumlu / compatible / fits /
  suitable / replacement / para / pour / fur / dla" sözcüğünden SONRA anılıyorsa başlık o modele satılan ürün sayılır
  (`accessory`). Kategori kuralı değildir.
- **Sonuç:** kimlik bulunmadıysa (`found=false`) karar `identity_miss` olur ve politika/kota/koruma izin verirse Shopping
  çalışır. Genel katalog yetersizliği tetiği (`broadAuto`) AÇILMADI; `thin`/`weak_evidence_only` tek başına tetik değildir.
  Yabancı fiyatlı (USD) gerçek ürünler "zayıf kanıt" sayılsa da kimliği doğrular; ikinci bir "kimlik+yeterlilik" karşılaştırması
  eklenmedi (ölçülen örnekte yeterlilik motoru da pilleri ana ürün saymıştı, ek kapı işe yaramazdı).
- **Bilinen sınır:** model, uyumluluk işaretinden sonra geçen meşru ana ürün başlıklarında ("Mac için ... Logitech MX
  Anywhere 3") yanlış `accessory` sayılabilir; bu hata yönü yalnız fazladan (kotayla sınırlı) Shopping aramasıdır, ürün gizlenmez.
- **Belirsiz fotoğraf (inceleme, değişiklik yok):** netleştirme modelin kararıdır (`interpreter.ts` istemi: aranacak tek ürün
  seçilebiliyorsa `search`; ürün seçilemiyor ya da hangisinin arandığı belli olmayan birden çok ürün varsa `clarify`) ve
  `CHAT_CLARIFY_V2` paneli bayrak arkasındadır. Düşük güven tek başına soru gerekçesi değildir: markasız ürünlerin çoğu
  `low` döner. Çok ürünlü masa fotoğrafında modelin tek ürün (laptop standı) seçmesi istem davranışıdır; sunucu tarafında
  güvenilir bir "birden çok ürün" sinyali yoktur. İstem değişikliği canlı değerlendirme ister, bu PR'a alınmadı.

## Geri alma

`CHAT_EXTERNAL_AUTO=` boş: otomatik arama kapanır, grounding ürün bölümü bugünkü gibi çalışır. `CHAT_EXTERNAL_SHADOW=` boş:
gölge kancaları hiçbir şey yapmaz. Kalıcı veri yoktur (kayıtlı sonuçlar ≤ 30 dk Redis).
