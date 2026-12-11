# CLAUDE.md

Bu dosya her oturumda okunur. Kurallar tartışmaya açık değildir; bir kuralı
değiştirmek gerekiyorsa önce bu dosya güncellenir, sonra kod yazılır.

## Ürün

Türkiye pazarı için creator destekli AI alışveriş platformu. Kullanıcı fotoğraf,
ürün linki veya doğal dil ile arar; sistem aynı ve benzer ürünleri farklı
mağazalarda karşılaştırır. Creator'lar koleksiyon yayınlar ve affiliate gelir elde eder.

Detay: `docs/architecture.md`. Terimlerin tanımı: `docs/glossary.md`.

## Stack

- Web ve API: TypeScript, Next.js (App Router), React
- Toplu işler: Python 3.12
- Veritabanı: PostgreSQL 16 + pgvector
- Cache ve kuyruk: Redis
- Görsel depolama: S3 uyumlu obje deposu

## Mimari sınır — en önemli kural

TypeScript tarafı ile Python tarafı **birbirini asla çağırmaz.** Aralarındaki tek
iletişim kanalı PostgreSQL ve kuyruktur (Redis kuyruğu; link çözümlemede
`LINK_QUEUE_BACKEND=vercel` iken Vercel Queues, karar 0107).

- Python: kuyruktan iş alır, veritabanına yazar. Herkese açık hiçbir HTTP
  endpoint'i sunmaz. Vercel'de çalışan kuyruk abonesi özel, yalnızca platformun
  kuyruk bildirimiyle tetiklenen bir fonksiyondur; TypeScript onu çağırmaz.
- TypeScript: veritabanından okur. Python'a iş vermek için kuyruğa mesaj bırakır.

Bu kural bozulursa iki servis arası senkron bağımlılık oluşur ve mimarinin
tamamı anlamını yitirir.

## Değişmez kurallar

1. **İstek yolunda model çağrısı yok.** Sekiz istisna var:
   - Kullanıcının yüklediği görselin embedding'i. `EmbeddingService`
     arkasından geçer ve görsel hash'i ile cache'lenir.
   - Arama turu anlık sorgu yorumu (ana sayfada `/?q=`, eski `/ara`; karar 0062, 0171, 0176, 0204): yalnızca `GEMINI_REALTIME_ENABLED`
     açıkken, metin süzgecinden geçen sorgu için, kısa zaman aşımıyla, günlük
     tavanla; sonuç `query_interpretation`'a yazılır ve yeniden kullanılır,
     hata deterministik aramaya düşer, model ürün/fiyat üretmez.
     Karar 0210 (`QUERY_INTENT_V2_ALT_TERMS`, varsayılan kapalı): aynı tek IntentV2 çağrısının
     şemasına en fazla 3 doğrulanmış alternatif arama terimi eklenir (ek çağrı yok); yalnız
     metin kapısının slotlarına eş anlamlı olarak girer, sıralamaya/vektöre/filtreye karışmaz,
     orijinal sorgu aynen kalır, hata ya da eksik alanda eski davranış.
   - Konuşmalı keşif (ana sayfada `/?s=<id>`, karar 0074, 0204): oturumlu kullanıcının kendi mesajı
     başına tek Gemini çağrısı; `ChatInterpreter` arkasında, katı şemalı,
     `CHAT_DISCOVERY_ENABLED=true` bayrağıyla (varsayılan kapalı), her çağrı
     `api_usage`'a yazılır, kullanıcı başına saatlik tavanı vardır ve arama turu
     bütçesinden ayrıdır; model yalnızca niyet çıkarır — ürün, fiyat, SQL üretmez.
     Karar 0203 (`CHAT_RESULT_ANSWER`, varsayılan kapalı, kullanıcı izin listesiyle
     pilot) bu cümleyi tek noktada genişletir: kullanıcı gösterilen sonuçlar hakkında
     soru sorduğunda AYNI tek çağrının girdisine o turda katalogdan okunan en çok 8
     ürünün doğrulanmış alanları (başlık, marka, mağaza, fiyat, teklif sayısı) eklenebilir;
     model bu gerçeklerden, her paragrafı sunucuda doğrulanan alıntıyla (delil) desteklenen
     kısa bir cevap yazabilir. Ürün, fiyat, teknik özellik ya da performans/kalite iddiası
     üretmez; doğrulanamayan cevap atılıp modelsiz özete düşülür; ek çağrı yoktur, cevap
     sohbet mesajı olarak saklanır (kural 3).
     Karar 0234 (`CHAT_ANALYSIS`, varsayılan kapalı) bu istisnayı mesaj başına EN FAZLA
     İKİ çağrıya çıkarır: ikincisi (`api_usage.operation = chat_analysis`, ayrı günlük ve
     kullanıcı başına saatlik tavan) yalnızca turun hazır sonuç snapshot'ının ilk ≤8
     ürününün doğrulanmış alanları üzerinde değerlendirmedir; sonuçlar gösterildikten
     SONRA arka planda çalışır (ürünler beklemez), her paragrafı 0203 doğrulayıcısından
     geçer, geçmeyen gösterilmez ve snapshot satırı olarak saklanır (kural 3). Tur başına
     iki çağrı tavanı `chat_turn.model_calls` ile atomik tutulur; filtre/sıralama
     aksiyonlarında analiz yoktur. Model yine ürün, fiyat ya da kimlik üretmez.
   - Sohbet görsel eki (karar 0078, 0091): sohbet mesajına (ilk mesaj ya da
     sohbet içi sonraki mesaj) eklenen, önceden işlenmiş (≤512 px, EXIF'siz)
     görsel, aynı tek Gemini çağrısına çok kipli girdi olarak eklenir; yalnızca
     `CHAT_IMAGE_ENABLED=true` ile (varsayılan kapalı). Görsel normal mesajın
     ekidir, ayrı bir akış değildir. Takip turlarında görselin kendisi değil,
     saklanan yapılandırılmış özeti kullanılır; yalnızca özet yoksa ya da mesaj
     görsele açıkça atıf yapıyorsa görsel yeniden eklenir (tur başına yine tek
     çağrı). Model yine yalnızca niyet çıkarır; görselden ürün/fiyat üretmez.
   - Sohbette ürün linki tercihi (karar 0090): sohbet mesajındaki link
     modele ASLA gitmez; link modelsiz, mevcut link kuyruğuyla çözülür. Yalnızca
     `CHAT_LINK_ENABLED` ve `CHAT_LINK_INTERPRET_ENABLED` açıkken, deterministik
     ayrıştırmanın çözemediği "daha spor" gibi tercih metni için, URL'si ayıklanmış
     kullanıcı metniyle, 0074'ün aynı tek çağrı/`api_usage`/tavan hattından. Üçüncü
     taraf sayfa metni, başlığı ya da görseli modele gitmez; model yalnızca
     lexicon'la doğrulanan tercih alanları üretir — ürün, fiyat, stok, satıcı değil.
   - İnternet ürün araması (karar 0102): arama turu (`/?q=`), sohbet ve link araması (`/sohbet/link`; eski `/ara*`, karar 0176)
     sonuç sayfası başına en fazla bir Gemini çağrısı (Google Search grounding
     + URL Context); `WEB_SEARCH_ENABLED=true` bayrağıyla (varsayılan kapalı;
     üretimde ayrıca `WEB_SEARCH_LEGAL_APPROVED=true` gerekir), `GeminiWebGrounding`
     arkasında, metin süzgecinden geçen sorgu için (kullanıcı görseli ve kişisel
     veri modele/aramaya gitmez), kısa zaman aşımıyla, günlük tavan, kişi başına
     limit ve tek-uçuş kilidiyle; her çağrı `api_usage`'a yazılır, bütçesi diğer
     Gemini akışlarından ayrıdır. Sonuçlar katalog verisi DEĞİLDİR: veritabanına
     yazılmaz, önbelleğe alınmaz (Google şartları); yalnızca `api_usage` izi kalır.
     Sonuçlar katalog kartlarıyla aynı ızgarada, aynı kartla gösterilir ve Google Search
     Suggestions ile birlikte, değiştirilmeden gösterilir (karar 0106). Model ürün ve fiyat
     "bulur" ama gösterilen her bağlantı ve fiyat doğrulama süzgecinden geçer;
     doğrulanamayan fiyat gösterilmez. Hata/kapalı bayrak: veritabanı sonuçları
     aynen kalır.
   - Anlamsal arama sorgu vektörü (karar 0178): yalnızca `SEMANTIC_SEARCH_MODE=shadow` iken
     (varsayılan `off`), ana sayfadaki (`/?q=`, `/?s=`) arama sonucu kullanıcıya döndükten SONRA arka planda,
     beklenmeden; sorgu başına en fazla bir Jina (`jina-embeddings-v3`, `retrieval.query`) çağrısı,
     kısa zaman aşımı, tek deneme, süreç önbelleği, günlük tavan, aynı anda en fazla iki ölçüm.
     Metin süzgecinden (`queryContentIneligibility`) geçmeyen sorgu sağlayıcıya gitmez. Her çağrı
     `api_usage`'a yazılır. Gölge modda sonuç DEĞİŞMEZ; yalnızca sayısal ölçüler
     (`semantic_shadow_event`) saklanır, sorgu metni ve özeti saklanmaz. Model ürün/fiyat üretmez;
     benzerlik ürün kimliği kanıtı değildir.
   - Anlamsal metin araması (karar 0178, 0190): sorgu metninin embedding'i, yalnızca
     `SEMANTIC_SEARCH_MODE` `shadow` (sonuç değişmez, arka planda ölçü) ya da `on` iken
     (varsayılan kapalı), KVKK süzgecinden geçen sorgu için, kısa zaman aşımıyla, günlük tavanla,
     sağlayıcı sağlık devresiyle; her çağrı `api_usage`'a yazılır. `on` yalnızca hazır ve model
     uyumlu indeks varken sonuca karışır; metin sonucu düşmez, her hata metin aramasına düşer.
   - Sohbet içi araştırma koşusu (karar 0273): yalnızca `CHAT_RESEARCH` açıkken (varsayılan kapalı;
     üretimde ayrıca `RESEARCH_LEGAL_APPROVED=true`), kullanıcı mesajının yanıtından sonra arka planda;
     koşu başına en fazla 18 Gemini çağrısı ve 2 arama turu, günlük harcama tavanıyla, her çağrı
     `api_usage`'a yazılır. Arama servisine yalnız kişisel veri süzgecinden geçen ürün sorgusu gider.
     Üçüncü taraf sayfa metni modele YALNIZ bu koşuda, güvenilmeyen veri olarak gider ve saklanmaz.
     Gösterilen her bilgi kaynakta doğrulanmış bir alıntıya dayanır; model katalog ürünü ve TL fiyatı üretmez.
     Karar 0275: aynı bayrakla, araştırma konusu açık ya da soru biçimindeki mesajda, yorum çağrısına
     EK olarak yanıttan ÖNCE tek bir yönlendirici çağrısı (soru / araştırma / düz arama kararı ve plan);
     girdisi sohbet metni, koşullar ve gösterilen ürün başlıklarıdır, ad ve kimlik gitmez; 15 sn
     sınırı, aynı günlük tavan, `api_usage`; hata olursa tur eski yoldan sürer.
   Başka hiçbir yerde istek anında LLM veya model çağrısı yapılmaz.
2. **Benzerlik sorgu anında hesaplanmaz.** `similarity_edge` tablosu toplu işle
   doldurulur, istek yolu sadece okur.
3. **Her AI çıktısı saklanır** (istisna: internet arama sonuçları katalog verisi
   değildir, kalıcı saklanmaz; karar 0102). Yorum özeti, kategori tahmini, öznitelik
   çıkarımı bir kez üretilir ve veritabanına yazılır. Maliyet katalog
   büyüklüğüyle ölçeklenir, kullanıcı sayısıyla değil.
4. **`price_point` değiştirilemez.** Sadece INSERT. UPDATE veya DELETE yazan
   kod reddedilir. Düzeltme gerekiyorsa yeni satır eklenir.
5. **Şemanın tek sahibi var.** Migration'ları yalnızca `packages/db` yazar.
   Python tarafı okur ve yazar ama migration üretmez.
6. **İş mantığı `packages/core` içindedir.** `apps/web`, `apps/mcp` ve ileride
   `apps/api` ince istemcilerdir. Bir iş kuralını app klasörüne yazma.
7. **Toplama işleri idempotent.** Aynı feed iki kez işlendiğinde sonuç
   değişmez. `(merchant_id, external_id)` üzerinde unique kısıt vardır.
8. **Her dış çıkış `click` kaydı üretir.** Merchant'a giden hiçbir link
   attribution kaydı olmadan oluşturulmaz.
   İstisna (karar 0102): Google Search grounding sonuçlarının bağlantıları
   Google şartları gereği izlenemez ve araya yönlendirme/ara sayfa konamaz; bu
   yüzden internet arama sonuçları (katalogda `offer` olmayan, affiliate olmayan)
   doğrudan mağaza adresine, `nofollow noopener sponsored` ile verilir ve `click`
   üretmez. Kaynak rozeti yoktur; ızgara sonunda tek satır "gelir ortaklığı kapsamında
   değildir" notu vardır (karar 0106).
9. **Her model çağrısı `api_usage` tablosuna yazılır.** Maliyet ölçülemiyorsa
   kontrol edilemez.
10. **Yüklenen görsel saklanmaz.** Embedding ve hash tutulur; ham dosya en fazla
    30 gün geçici depoda kalır. Detay: `docs/kvkk.md`.
    İstisna (karar 0078, 0091): sohbete eklenen görsel, sohbetin kendisiyle aynı
    ömürde (en fazla 90 gün) yalnızca sahibine görünür tutulur; sohbet silinince gider.
    Ana sayfadan yeni sekmeye taşınırken tarayıcıda yalnızca tek kullanımlık, en
    fazla 60 sn yaşayan geçici bir kayıt (IndexedDB) bulunur; sunucu teslim alınca
    ya da süre dolunca silinir.
11. **Seçilmiş içerik kullanıcı keşfi gibi etiketlenmez.** `public_find.source`
    ayrımı arayüzde korunur.
12. **Sponsorlu içerik her zaman rozetlidir.** Veritabanı kısıtı bunu zorunlu
    tutar, arayüz de gizleyemez.
13. **Tanımsız analitik olayı gönderilmez.** Olay adları `docs/events.md`
    içinde tanımlıdır.
14. **Migration'lar geriye uyumludur.** Önce kolon eklenir, kod dağıtılır, sonra
    eski kolon kaldırılır. Tek adımda kolon silen migration reddedilir.

## Kesinlikle yapılmayacaklar

- Scraping'i birincil veri kaynağı yapmak. Feed, API ve affiliate ağı kullanılır.
- Ayrı vektör veritabanı eklemek. pgvector yeterli; sınıra gelindiğinde ayrıca konuşulur.
- Mikroservis bölmek, Kubernetes, Kafka, event bus, GraphQL, CQRS eklemek.
- `localStorage` veya `sessionStorage` kullanımı olmadan çalışamayan bir akış kurmak.
- SEO rotalarında giriş modali göstermek. Bkz. `docs/decisions/0002`.
- Trend sayfalarını günlük değiştirmek. Günlük rotasyon yalnızca `/kesfet` içindir.
- Analitik yüküne veya hata kayıtlarına kişisel veri koymak.
- Sıralamada komisyon oranını belirleyici yapmak. Komisyon sadece eşit
  koşullarda ayrıştırıcıdır.

## Klasör yapısı

```
/apps
  /web          Next.js — public site, SEO sayfaları, creator profilleri
  /mcp          MCP sunucusu — ChatGPT ve diğer MCP istemcileri
/packages
  /core         iş mantığı: arama, alternatif bulma, attribution
  /db           şema, migration, tip üretimi. Şemanın tek sahibi.
  /ui           paylaşılan React bileşenleri
/services
  /ingest       Python — feed toplama, embedding, eşleştirme, benzerlik
/docs           bu belgeler
```

## Çalışma şekli

- Bir görev tek klasörle sınırlı kalmalı. Birden fazla klasöre yayılıyorsa
  görev çok büyüktür, böl.
- Şema değişikliği gerektiren her iş önce `docs/schema.sql` ve migration ile
  başlar, sonra kod yazılır.
- Yeni bir mimari karar alındığında `docs/decisions/` altına kısa bir dosya
  eklenir: karar, gerekçe, reddedilen alternatif.
- Test: iş mantığı `packages/core` içinde birim testli olmalı. UI testleri
  şimdilik zorunlu değil. **Eşleştirme mantığı için regresyon test seti
  zorunludur** — eşik değiştiğinde neyin bozulduğu başka türlü görülemez.

## Dağıtım protokolü (Claude Code)

Ayrıntı: `docs/decisions/0198`. Kullanıcı her değişikliği Claude Code ile birlikte inceler; ayrı bir
onay kapısı (PR, `risk-approved`, auto-merge, merge queue) yoktur. Varsayılan akış doğrudan `main`'e
push'tur; `main`'e her push otomatik üretim dağıtımıdır. Görev bitince:

1. İlgili testleri yerelde çalıştır; sonucu olduğu gibi raporla. Push'tan önce `tsc` ve Biome temiz olmalı.
2. Değişikliği `main` üzerinde commit et ve `git push origin main` ile doğrudan gönder. Kullanıcı
   açıkça PR isterse ya da değişiklik riskliyse (şema/migration, auth, yıkıcı SQL) ayrı dal + PR açılabilir;
   bu durumda da onay etiketi yoktur.
3. Push sonrası CI ve `deploy/vps-production` durumunu izle (`gh run watch` / commit durumları). Kırmızı
   kontrolü atlama, yeniden koşturup geçirmeye çalışma; nedenini düzelt ya da raporla.
4. Silme ve force-push main'de yasaktır (kural seti); `--force` kullanma, geçmişi yeniden yazma.
5. Manuel müdahale gerektiren her şeyi (kırmızı CI, başarısız dağıtım, çakışma) açıkça bildir.

## Tema ve tipografi

Varsayılan açık tema, cihaz tercihi koyuysa koyu. İki tema da ilk günden
tanımlı. Renk belirteçleri `docs/design.md` içinde; hiçbir renk kod içine
gömülmez.

Font IBM Plex Sans, **depodan servis edilir**. Google Fonts veya başka bir
üçüncü taraf CDN'inden font, ikon veya betik çekilmez — kullanıcı IP'sini yurt
dışına aktarır. Bkz. `docs/decisions/0009-font.md`.

**Tek istisna — GA4 ölçüm betiği (karar 0087):** yalnızca `GA4_MEASUREMENT_ID`
tanımlıysa ve ziyaretçi **analitik çerez rızası** verdiyse `ConsentGate`
arkasında yüklenir; rıza geri alınınca anında durur. Yalnızca arındırılmış
sayfa yolu ile `page_view` gönderilir; arama metni, sorgu parametresi, token,
kimlik ve yönetim sayfaları gönderilmez.

**İkinci istisna — Umami ölçüm betiği (karar 0116):** kendi işlettiğimiz Umami
örneğinden (`UMAMI_BASE_URL`, bizim alt alan adımız; üçüncü taraf hizmet
sağlayıcı değil). Yalnızca `UMAMI_WEBSITE_ID` ve `UMAMI_BASE_URL` tanımlıysa ve
ziyaretçi **analitik çerez rızası** verdiyse `ConsentGate` arkasında yüklenir;
rıza geri alınınca gönderim anında durur. Otomatik izleme kapalıdır; yalnızca
arındırılmış sayfa yolu (GA4 ile aynı süzgeç, güvenli `utm_*` korunur) ile
sayfa görüntüleme ve `docs/events.md`'de tanımlı olaylar gönderilir. API
anahtarı yalnızca sunucuda durur.

**Üçüncü istisna — Google Tag Manager (karar 0219):** yalnızca
`GTM_CONTAINER_ID` tanımlıysa; Consent Mode v2 varsayılanı (hepsi `denied`,
reklam sinyalleri kalıcı) GTM'den önce basılır, GA4 etiketi GTM içindedir
(sitede doğrudan gtag.js yok). Yönetim alanında yüklenmez.
**Dördüncü istisna — Microsoft Clarity (karar 0219):** yalnızca
`CLARITY_PROJECT_ID` tanımlıysa ve ziyaretçi **analitik çerez rızası**
verdiyse; rıza yokken hiç yüklenmez. Olaylar yalnızca `docs/events.md`
"GTM / dataLayer" tablosundadır. Başka hiçbir üçüncü taraf betik bu
istisnalardan yararlanamaz.

## Dil ve içerik

- Arayüz dili Türkçe. Kod, değişken adı, tablo adı, commit mesajı İngilizce.
- Kullanıcıya görünen metinlerde ALL CAPS kullanma. Türkçede büyük harf
  dönüşümü i/ı ve I/İ nedeniyle bozulur.
- "Satın al", "dupe" ve "ucuz" kelimeleri arayüzde geçmez. Karşılıkları
  `docs/glossary.md` içinde.
- Para birimi TRY. Fiyatlar kuruş cinsinden tamsayı olarak saklanır, asla float.
- Tüm zaman damgaları `timestamptz`, UTC.
