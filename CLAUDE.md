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
iletişim kanalı PostgreSQL ve kuyruktur (Redis kuyruğu; karar 0107, 0281).

- Python: kuyruktan iş alır, veritabanına yazar. Herkese açık hiçbir HTTP
  endpoint'i sunmaz.
- TypeScript: veritabanından okur. Python'a iş vermek için kuyruğa mesaj bırakır.

Bu kural bozulursa iki servis arası senkron bağımlılık oluşur ve mimarinin
tamamı anlamını yitirir.

## Web ve mobil tek altyapı (karar 0390)

- Ortak özellik önce sunucuda (`packages/core`) uygulanır; iş mantığı web ve mobilde ayrı yazılmaz.
- Render ya da istemci kodu ücretli çağrı başlatmaz, iş kaydı yazmaz (mevcut istisnalar karar 0390
  geçişiyle kaldırılıyor; yenisi eklenmez).
- Ortak bir özellik web'de ve mobilde gösterilmeden ve parite testi eklenmeden bitmiş sayılmaz.
  Bilinçli platform istisnası gerekçesiyle `docs/mobile-parity.md`'ye yazılır.
- İstemcinin bildirdiği sürüm ve yetenek **hiçbir zaman yetki vermez**; yalnız sunumu uyarlar.
- `/api/mobile/v1` yalnız eklemeyle değişir; dağıtılmış eski uygulama çalışmaya devam etmelidir.

## Değişmez kurallar

1. **İstek yolunda model çağrısı yok.** Yalnızca aşağıdaki istisnalar vardır.
   Hepsinde ortak kurallar: bayrakla açılır (varsayılan kapalı), her çağrı
   `api_usage`'a yazılır, kısa zaman aşımı + günlük tavan vardır, hata
   deterministik/veritabanı sonucuna düşer, model ürün/fiyat/SQL/kimlik üretmez (yalnızca
   niyet çıkarır ya da doğrulanmış gerçekleri özetler), kullanıcı girdisi önce
   metin/KVKK süzgecinden geçer. Ayrıntı ve bayrak adları ilgili kararda (`docs/decisions/`):
   - Yüklenen görselin embedding'i: `EmbeddingService` arkasında, görsel hash'i ile cache'li.
   - Sohbet fotoğrafının görsel sırası (karar 0341): `CHAT_IMAGE_RERANK=on` + `CHAT_IMAGE_RERANK_LEGAL_APPROVED=true`
     (varsayılan kapalı); fotoğrafın vektörü `EmbeddingService` arkasında (Jina), yalnız adayların toplu işle
     üretilmiş görsel vektörü varsa; tek deneme + günlük tavan; yalnız sırayı değiştirir, hata metin sırasına düşer.
   - Arama turu anlık sorgu yorumu (ana sayfada `/?q=`; karar 0062, 0171, 0176, 0204):
     `GEMINI_REALTIME_ENABLED`; sonuç `query_interpretation`'a yazılır ve yeniden kullanılır.
     Karar 0210 (`QUERY_INTENT_V2_ALT_TERMS`): aynı tek çağrıya en fazla 3 doğrulanmış
     alternatif terim eklenir (ek çağrı yok); sıralamaya/vektöre/filtreye karışmaz.
   - Konuşmalı keşif (`/?s=<id>`; karar 0074, 0204): `CHAT_DISCOVERY_ENABLED`; oturumlu
     kullanıcının mesajı başına tek Gemini çağrısı, `ChatInterpreter` arkasında, katı şemalı,
     kullanıcı başına saatlik tavan. Bu çağrıya iki genişleme bağlıdır:
     * Karar 0203 (`CHAT_RESULT_ANSWER`): aynı çağrıya turda okunan en çok 8 ürünün doğrulanmış
       alanları (başlık, marka, mağaza, fiyat, teklif sayısı) eklenebilir; her paragraf sunucuda
       alıntıyla (delil) doğrulanır, doğrulanamayan cevap atılıp modelsiz özete düşülür; ek çağrı
       yok; teknik özellik/performans/kalite iddiası yok; cevap sohbet mesajı olarak saklanır (kural 3).
     * Karar 0234 (`CHAT_ANALYSIS`): mesaj başına EN FAZLA İKİ çağrı; ikincisi
       (`api_usage.operation = chat_analysis`, ayrı günlük ve saatlik tavan) sonuçlar gösterildikten
       SONRA arka planda, snapshot'ın ilk ≤8 ürünü üzerinde; paragraf 0203 doğrulayıcısından
       geçmezse gösterilmez; tavan `chat_turn.model_calls` ile atomik tutulur; filtre/sıralama
       aksiyonlarında analiz yoktur.
   - Sohbet görsel eki (karar 0078, 0091): `CHAT_IMAGE_ENABLED`; ≤512 px EXIF'siz görsel aynı
     tek çağrıya girer, ayrı akış değildir; takip turlarında saklanan özet kullanılır.
   - Sohbette ürün linki (karar 0090): link modele ASLA gitmez, modelsiz link kuyruğuyla
     çözülür; yalnızca URL'si ayıklanmış tercih metni (`CHAT_LINK_ENABLED` +
     `CHAT_LINK_INTERPRET_ENABLED`; hesap listesi `CHAT_LINK_USERS`, karar 0331) modele gider. Üçüncü taraf sayfa metni/başlığı/görseli
     modele gitmez.
     Karar 0355 (yukarıdaki cümlenin istisnası): araştırma açıkken linkteki ürünün sayfa başlığı ve markası
     (sayfa okunamadıysa adresten çıkan ürün adı) araştırmaya OLDUĞU GİBİ verilir; ek süzgeç ya da
     "güvenilmeyen veri" işareti yoktur. Sayfa metni, görsel ve adresin kendisi gitmez.
   - İnternet ürün araması (karar 0102, 0106): `WEB_SEARCH_ENABLED` + hesap listesi `WEB_SEARCH_USERS` (karar 0331) (üretimde ayrıca
     `WEB_SEARCH_LEGAL_APPROVED`); sonuç sayfası başına en fazla bir Gemini çağrısı (Google Search
     grounding + URL Context), `GeminiWebGrounding` arkasında; kullanıcı görseli ve kişisel veri
     gitmez. Sonuçlar katalog verisi DEĞİLDİR: kaydedilmez, önbelleğe alınmaz; doğrulanamayan
     fiyat gösterilmez; Google Search Suggestions değiştirilmeden gösterilir.
   - Anlamsal arama (karar 0178, 0190): `SEMANTIC_SEARCH_MODE` off|shadow|on (varsayılan off);
     sorgu başına en fazla bir Jina çağrısı, tek deneme, sağlayıcı sağlık devresi. `shadow`: sonuç
     kullanıcıya döndükten SONRA arka planda, sonuç DEĞİŞMEZ, yalnızca sayısal ölçü saklanır (sorgu
     metni saklanmaz). `on`: yalnızca hazır ve model uyumlu indeks varken sonuca karışır, metin sonucu
     düşmez, hata metin aramasına düşer. Benzerlik ürün kimliği kanıtı değildir.
   - Sohbet içi araştırma (karar 0273, 0275): `CHAT_RESEARCH` (üretimde ayrıca
     `RESEARCH_LEGAL_APPROVED`); tur kapanınca arka planda, koşu başına en fazla 18 Gemini çağrısı
     ve 2 arama turu, günlük harcama tavanı. Arama servisine yalnız kişisel veri süzgecinden geçen
     ürün sorgusu gider; üçüncü taraf sayfa metni modele YALNIZ bu koşuda, güvenilmeyen veri olarak
     gider ve saklanmaz; gösterilen her bilgi doğrulanmış kaynak alıntısına dayanır; model katalog
     ürünü/TL fiyatı üretmez. Karar 0312/0320: ayrı yönlendirici çağrısı YOKTUR; araştırma kararı,
     bayrakla (`CHAT_DIRECTOR` + `CHAT_DIRECTOR_USERS`; `*` = herkes, karar 0328) açılan yorumlayıcı çağrısının `research`
     hamlesidir (tur başına en fazla 2 mantıksal sohbet çağrısı); Director kapalıysa araştırma başlamaz.
     Karar 0348: karar çağrıdaki tek zorunlu amaç alanından (`goal`) türer; bir ürünün benzerini istemek ve model
     karşılaştırmak da araştırmadır (kelime listesi yok). Cevap tek metindir: yalnız denetimden geçen bölüm, hazır
     oldukça sırayla yayımlanır ve değişmez; ürün kartları metin bitince gelir. Hiç bölüm yayımlanamazsa katalog
     araması, araştırmanın tamamlanamadığı söylenerek gösterilir. Karar 0354: ürün seçilebilen fotoğraflı arama turu,
     araştırma açıkken `goal` ne olursa olsun araştırılır (tanınan üründe benzerleri, tanınmayanda öne çıkan modeller);
     araştırmaya yalnız modelin çıkardığı ürün metni ve kullanıcının yazdığı koşul gider, görsel gitmez.
     Karar 0356: tanınan üründe (fotoğraf ya da link) kullanıcı benzeri/alternatif istemediyse ürünün kendisi
     araştırılır ve onun ilanları değerlendirilir.
   - Sohbet danışman değerlendirmesi (karar 0302; 0234'ün yerine): `CHAT_ADVISOR=on` + `CHAT_ADVISOR_USERS` (varsayılan
     kapalı); turun ikinci ve son sohbet çağrısı (niyet + danışman ≤2). Karar 0356: ürün olan HER turda (metin,
     fotoğraf, link, benzeri, devam sorusu) aynı çekirdek çalışır; niyet yalnız derinliği belirler, tam model
     aramasında yalnız o modelin ilanları değerlendirilir, adaylar (≤12) gösterilen listenin tamamından sunucuda
     seçilir; liste hakkındaki devam sorusu yeni aramaya dönüşmez; araştırmalı turda kapanış önerisinin yerini
     danışman alır. Ürün kartlarından ÖNCE gösterilir; 8 sn'de yetişmezse kapanır, cevaba sonradan metin eklenmez. Girdi yalnız turun doğrulanmış ürün kanıtlarıdır (katalog kartı + varsa
     normalize özellik/açıklama/kimlik kayıtları); mağaza açıklaması güvenilmeyen veridir ve talimat
     sayılmaz. Çıktı katı şema + kanıt-iddia doğrulayıcıdan geçer (kanıtsız ürün iddiası, uydurma
     kimlik/fiyat, aday kümesini aşan üstünlük etiketi reddedilir); geçmeyen parça gösterilmez.
     Günlük ve kullanıcı başına saatlik tavan, her deneme `api_usage`, 8 sn sınırı; hata olursa
     yalnız modelsiz değerlendirme (0201) kalır.
   - Sohbette genel rehber (karar 0308): `CHAT_GUIDANCE=on` + `CHAT_GUIDANCE_USERS` (varsayılan kapalı;
     `*` = herkes, karar 0328). Yeni çağrı DEĞİLDİR: niyet çağrısının çıktısına kök alan `guidance` eklenir
     (çağrı sayısı, tavanlar, `api_usage` aynı; çıktı tavanı 768→1.600). Model yalnız genel alışveriş/teknik
     bilgi yazar; katalog ürünü/fiyatı/stoku üretmez. Parçalar kaydedilmeden ÖNCE sunucuda bağımsız
     denetlenir (ürün kimliği, gösterilen başlıkla örtüşme, TL tutarı, açık tarih; modelin etiketi tek
     başına yetmez); yalnız doğrulanan parça kaydedilir ve gösterilir, SSE önizlemesi rehber taşımaz.
     Güncel/değişken ya da yüksek riskli işaretli parça doğrulayıcı olmadığından gösterilmez.
   - Harici (canlı internet) ürün değerlendirmesi (karar 0324): `CHAT_LIVE_ADVISOR=on` + mevcut `CHAT_ADVISOR`
     kapısı (`CHAT_ADVISOR_USERS`; varsayılan kapalı; 30 Aralık 2026 kullanıcı hukuki onayıyla üretimde herkese açık). YALNIZ kullanıcı açıkça değerlendirme ya da tavsiye
     istediğinde ("hangisini almalıyım", "en mantıklı seçenek", "karşılaştır ve öner"); fiyat/bütçe/renk/olgusal karşılaştırma ve
     süzgeç modelsizdir. Sohbet turu başına EN FAZLA bir çağrı (mevcut danışman altyapısı: strateji, katı şema, kanıt-iddia
     doğrulayıcı, günlük + kullanıcı başına saatlik tavan, her deneme `api_usage`, 20 sn sınırı); danışmanlıkta SerpApi çağrısı yapılmaz.
     Girdi yalnız mevcut kanıttır (başlık, mağaza, listedeki fiyat; katalog ürünü gerçek kimlikle); başlıklar güvenilmeyen veridir ve
     talimat sayılmaz; model ürün/fiyat/kimlik/özellik/stok/renk üretmez. Çıktı veritabanına YAZILMAZ (kural 3, karar 0323): yalnız ≤ 30 dk
     oturum kaydında; hata ya da doğrulanamayan çıktıda modelsiz olgu özeti kalır. Hukuki onay yerine geçmez.
   - Sohbette niyet ve yetenek kararı (karar 0344): `CHAT_NEED_ROUTING=on` + `CHAT_NEED_ROUTING_USERS` (varsayılan
     kapalı; `*` = herkes, yalnız pilot sonrası onayla). Yeni çağrı DEĞİLDİR: yorumlayıcı çağrısının çıktısına `need`
     alanı ve aramasız cevap eylemi `reply` eklenir. Ürün istemeyen niyette arama yapılmaz, önceki ürünler ve niyet
     korunur; yetenek listesi hesabın gerçek bayraklarından kurulur. Canlı ürün ve ikinci el araması bu bayrakla model
     kararından sonra koşar; model cevabı yoksa ham mesaj koşulsuz aranmaz. Kelime/kategori yasak listesi eklenmez.
   - Sohbette geçici başlangıç cümlesi (karar 0374): `CHAT_PROGRESS_OPENING=on` (`CHAT_PROGRESS` + `CHAT_PROGRESS_USERS`
     kapısı; varsayılan kapalı). Yeni çağrı DEĞİLDİR: yorumlayıcı çıktısına `opening` alanı eklenir. Cümle yalnız
     kullanıcının söylediğini tekrar eder; sunucu kapılarından sonra tur gerçekten aramaysa ve denetimden geçerse
     gösterilir. `chat_turn.intent` içinde durur, sohbet mesajına yazılmaz.
   Başka hiçbir yerde istek anında LLM veya model çağrısı yapılmaz.
2. **Benzerlik sorgu anında hesaplanmaz.** `similarity_edge` tablosu toplu işle
   doldurulur, istek yolu sadece okur.
3. **Her AI çıktısı saklanır** (istisna: internet arama sonuçları katalog verisi
   değildir, kalıcı saklanmaz; karar 0102. Canlı alışveriş sonuçları da veritabanına YAZILMAZ: yalnız ≤ 30 dk
   ömürlü, sohbete bağlı Redis oturum kaydı olarak tutulur, sohbet/hesap silinince silinir; karar 0323. Bu teknik
   kural ticari kullanım/önbellekleme hakkının hukuki onayı DEĞİLDİR). Yorum özeti, kategori tahmini, öznitelik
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
8. **Her dış çıkış bir tıklama kaydı üretir.** Merchant'a giden hiçbir link
   attribution kaydı olmadan oluşturulmaz. Katalog teklifi için `click`; katalog dışı canlı alışveriş teklifi için
   ayrı `external_click` (karar 0323): sahte `offer_id` üretilmez, çıkış yalnız `/git/x/...` yolundan olur, kayıt
   yazılamazsa yönlendirme yapılmaz (fail-closed).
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

- Yetişkin ve cinsel sağlık ürünlerini (cinsel oyuncak, erotik ürün, fantezi iç giyim, prezervatif, kayganlaştırıcı)
  aramak, listelemek ya da sağlayıcıya sorgu olarak göndermek (karar 0411). Bu kural için tutulan deterministik liste
  (`packages/core/src/safety/adult-rules.json`), "kelime/kategori yasak listesi eklenmez" ifadesinin (karar 0344)
  TEK istisnasıdır.
- Scraping'i birincil veri kaynağı yapmak. Feed, API ve affiliate ağı kullanılır. İki istisna: yazılı izinli Cimri
  verisi (karar 0385) ve karar 0389'da adı geçen mağazaların site haritası + ürün sayfası okuması (robots.txt'e
  uyulur, şartlarında yasak bulunan mağaza yazılı izinsiz eklenmez). Erişim reddi ya da bot doğrulaması aşılmaz.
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
  /mobile       Expo (Android + iOS); workspace dışı, yalnız `/api/mobile/v1` kullanır (karar 0345)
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

## AI sohbet kabul testi (kalıcı standart)

AI sohbet geliştirmelerinin (yorumlayıcı, netleştirme, tercih/bağlam, arama niyeti, sonuç doğruluğu)
kabulü HER ZAMAN gerçek AI sohbet deneyiminde yapılır (Playwright MCP ya da Claude in Chrome):

1. Ana sayfadaki sohbet kutusuna gerçek kullanıcı gibi mesajı yaz ve **gönder düğmesine bas**.
2. Adresin `/?s=<sohbet kimliği>` olduğunu doğrula. `/?q=` görünüyorsa sohbet AÇILMAMIŞ, sayfa
   yapay zekâsız aramaya düşmüştür (giriş yok, saatlik mesaj tavanı ya da bayrak): test SAYILMAZ.
3. Gerçek Gemini yanıtını bekle; netleştirme sorusu gelirse cevapla; aynı sohbette sürdür.
4. Yapay zekânın gösterdiği ürünlerin tamamını değerlendir.

Gerçek Gemini çağrılarının ücreti kabul edilmiştir; kota ve harcama sınırları (saatlik mesaj tavanı
dahil) gevşetilmez, tavana gelindiyse beklenir.

Kabul testinin YERİNE GEÇMEZ (yalnız kök neden teşhisinde kullanılır): `/?q=...` ya da `/ara/...`
üzerinden doğrudan arama, URL parametresiyle sorgu gönderme, doğrudan API çağrısı, sahte model
yanıtı, yalıtık retrieval testi, kayıtlı model yanıtı, yönetim panelindeki önizlemeler.

Her kabul testinde raporla: kullanıcının mesajı; yapay zekânın gerçek cevabı; netleştirme soruları
ve verilen cevaplar; listelenen ürünler ve mağaza dağılımı; sohbet arayüzünün ekran görüntüsü.

- Geçiş senaryosunu aynı sohbette dene: `iphone → iPhone 15 serisi → bilgisayar → Oyun → bilgisayar →
  telefon`; ayrıca yeni sohbetlerde bağımsız sorgular ve kategoriler arası geçişler.
- Her turda değerlendir: AI'ın gerçek yanıtı, sorunun anlamlılığı, dinamik seçenekler, bağlam/tercih
  yönetimi, aranan ürün türü, gösterilen ürünlerin doğruluğu, gereksiz arama/soru tekrarı, öneri gerekçesi.
- Hata giderildikten sonra aynı sohbeti gerçek modelle yeniden dene; raporda hangi turda ne gözlendiğini yaz.
- Gerçek sohbet yerel ortamda koşturulamıyorsa (giriş, katalog, anahtar) bunu raporda AÇIKÇA söyle;
  yerine geçen bir test "doğrulandı" diye sunulmaz.

## Arama kalitesi standardı (kalıcı, karar 0304)

Arama, sözlük, kategori, sıralama, uygunluk, niyet, netleştirme ya da embedding davranışını
değiştiren her iş:

1. Değişiklikten **önce** tabanı ölçer, sonra aynı setle yeniden ölçer (`bench:search`, salt okunur).
2. PR kapısını geçer (birim testleri + dondurulmuş katalog kapısı). Taban, kapıyı geçirmek için
   yenilenmez.
3. Doğrulanmış her hata için kalıcı `regression` sorgusu ekler.
4. Tek sorguya ya da tek kategoriye özel çözüm yazmaz; sonucu kategori bazında raporlar.
5. Uygunluğu derecelendirir (birincil niyet ≠ yalnız doğru tür); yapay zekâ taslağı etiketi insan
   onaylı saymaz.
6. Gerçek sohbette (aşağıdaki standartla aynı: `/?s=<id>`) farklı kategorilerde doğrular; tek başarılı
   cevapla genel başarı iddia etmez.

## Tema ve tipografi

Varsayılan açık tema, cihaz tercihi koyuysa koyu. İki tema da ilk günden
tanımlı. Renk belirteçleri `docs/design.md` içinde; hiçbir renk kod içine
gömülmez.

Font IBM Plex Sans, **depodan servis edilir**. Tek istisna: mobil Google giriş düğmesinde Google Sans
Medium (uygulama paketine gömülü; karar 0401). Google Fonts veya başka bir
üçüncü taraf CDN'inden font, ikon veya betik çekilmez — kullanıcı IP'sini yurt
dışına aktarır. Bkz. `docs/decisions/0009-font.md`.

**Üçüncü taraf betik istisnaları** (her biri yalnızca ilgili ortam değişkeni tanımlıysa;
hiçbiri başka betiğe emsal olmaz; yalnızca arındırılmış sayfa yolu ve `docs/events.md`'deki
olaylar gönderilir — arama metni, sorgu parametresi, token, kimlik, yönetim sayfası gönderilmez):
- GA4 (karar 0087) ve Umami (karar 0116; kendi işlettiğimiz örnek, `UMAMI_BASE_URL`, üçüncü taraf
  değil; otomatik izleme kapalı, API anahtarı yalnızca sunucuda): yalnızca ziyaretçi **analitik
  çerez rızası** verdiyse `ConsentGate` arkasında yüklenir; rıza geri alınınca anında durur.
- Google Tag Manager (karar 0219, 0339): `GTM_CONTAINER_ID` + analitik çerez rızası; rıza yokken
  hiç yüklenmez, Google Analytics'e istek gitmez. Consent Mode v2 varsayılanı (hepsi `denied`;
  reklam sinyalleri pazarlama rızasıyla, karar 0337) önce basılır, GA4 etiketi GTM içindedir (doğrudan
  gtag.js yok); adres/yönlendiren/başlık arındırılmış verilir; yönetim alanında yüklenmez.
- Microsoft Clarity (karar 0219): `CLARITY_PROJECT_ID` + analitik çerez rızası; rıza yokken hiç
  yüklenmez. Arama ve sohbet sayfalarında, serbest metinli adreslerde kayıt yapılmaz (karar 0339).
  Olaylar yalnızca `docs/events.md` "GTM / dataLayer" tablosundadır.

## Dil ve içerik

- Arayüz dili Türkçe. Kod, değişken adı, tablo adı, commit mesajı İngilizce.
- Kullanıcıya görünen metinlerde ALL CAPS kullanma. Türkçede büyük harf
  dönüşümü i/ı ve I/İ nedeniyle bozulur.
- "Satın al", "dupe" ve "ucuz" kelimeleri arayüzde geçmez. Karşılıkları
  `docs/glossary.md` içinde. Tek istisna (karar 0374): geçici başlangıç cümlesinde kullanıcının KENDİ yazdığı
  "ucuz" sözcüğü tekrar edilebilir.
- Para birimi TRY. Fiyatlar kuruş cinsinden tamsayı olarak saklanır, asla float.
- Tüm zaman damgaları `timestamptz`, UTC.
