# 0318: Trendler editoryal kapak yükleme altyapısı: teknik sözleşme

Durum: **kabul edildi; altyapı (çekirdek + şema + Route Handler + testler) uygulandı, bayrak KAPALI.** Yönetim paneli
arayüzü ayrı iştir. Dayanak: 0077 (kapak önceliği), 0316 (editoryal tasarım, §7 mağaza görseli kapak sayılmaz),
0062 (medya deposu), 0317 (sınıflandırma).

## Kararlar

1. Mevcut R2 (`ObjectStorage`) ve `image-pipeline` yeniden kullanılır; yeni servis/bağımlılık/tablo yok.
2. **Master 3:2**; diğer oranlar çalışma anında `object-fit: cover` + `object-position` (odak noktası) ile türetilir,
   oran başına dosya üretilmez. Sapma yalnız uyarıdır (±%2 dışı); 1:2'den dar ya da 3:1'den geniş reddedilir; en az 1200×800.
3. **Ayarlanabilir odak noktası:** `hero_focal_x/y` ∈ [0,1], ikisi birlikte; NULL = merkez.
4. **Sıra değişmez:** özel kapak → otomatik ürün kolajı → tek ürün → yer tutucu. `hero_image_url` okuma yolu olarak kalır.
5. **Kaynak türü yeni kapakta zorunlu** (tablo aşağıda). `legacy_url` yalnız yüklenmemiş eski (dış URL) kapaklar içindir.
6. Tek eklemeli migration (0156); ayrı `media_asset` tablosu yok. Bayrak `TREND_COVER_UPLOAD=on`, varsayılan kapalı.
7. Izgara ve kart oranları değişmez.

## R2 yetkilendirme (Cloudflare'in gerçek sınırları)

Cloudflare R2 S3 API token'larında izin düzeyleri **Object Read only** ve **Object Read & Write**'tır; ikisi de
**belirli kovalarla sınırlanabilir**. "Yalnız PutObject" düzeyi YOKTUR: *Object Read & Write* `PutObject`, `DeleteObject(s)`,
`CopyObject` ve `ListObjects`'i de içerir. (Kaynak: developers.cloudflare.com/r2/api/tokens.) Bu yüzden asgari yetki:

- **Yeni, yalnız medya kovasına** sınırlı *Object Read & Write* token'ı. Yedek kovası ve yedek anahtarları
  (`backup.env`, `R2_BACKUP_BUCKET`) kullanılmaz; ayrı Cloudflare hesabı/kovası olabilir, token ona erişemez.
- Kalan yetki farkı (list/delete) **kodda kapatılır**: `ObjectStorage` yalnız `put/head/delete/exists/publicUrl` sunar,
  listeleme yoktur; `delete` yalnız bu isteğin yarattığı ve hiçbir trende bağlı olmayan nesne için çağrılır.
- Token yalnız `web.env`'e girer (depoya asla). Tanımsızsa yükleme **kapalıdır** (`readStorageConfig` adla hata verir;
  yol 503 `not_configured` döner). Genel sayfa kodu `ObjectStorage.put`'u import etmez; yazma yalnız yönetim yolundadır.
- Bayrak açılmadan önce: token oluşturma/döndürme sahibi (Cloudflare hesap sahibi), ayrı bir günlük/denetimle belirlenir.
  Olası sertleştirme: R2 geçici kimlik bilgileri (önek kapsamlı, TTL'li); ayrı karar, şimdilik değil.
- Doğrudan (presigned) tarayıcı yüklemesi yok: sunucu doğrulayıp yeniden kodlamadan hiçbir bayt kalıcı olmaz.
- Geri alma: bayrak kapatılır; yüklenmiş nesneler içerik-adreslidir, değişmezdir, kalır.

## Yükleme yolu ve sınırlar

- **Route Handler** `POST /api/yonetim/trendler/[id]/kapak` (multipart). Savunma: bayrak (kapalıysa 404), yönetim ana makinesi,
  aynı-köken, oturum + `trends.manage` + yönetim oturumu süresi + **taze giriş** (403), akışta gövde sınırı; core yeteneği
  ikinci kez denetler. Yetkisiz isteğe 404.
- **Sınırlar (Caddy `request_body max_size 6MB`, ondalık 6.000.000 bayt kabul edilir):** dosya ≤ 5.000.000, tüm istek
  ≤ 5.100.000 (multipart payı ~900 KB), metin alanları ≤ 16 KB. Gövde `readBodyLimited` ile akarken sayılır
  (`Content-Length` yalan söylese de aşımda kesilir). İşlem hattı: ≤ 10 MB/≤ 50 MP kaynak (daha sıkı olan geçerli),
  uzun kenar ≤ 2400 px, WebP q82, SVG yok, büyütme yok, EXIF/GPS yeniden kodlamayla düşer.
- **Anahtar:** `trends/t<trend-id>/<sha256[0:32]>.webp` (yeni `trends` ad alanı). Önbellek `public, max-age=31536000, immutable`.
- Yönetici başına **saatte 30 başarılı yükleme** (denetim satırlarından sayılır). Duyarlı varyant (srcset) yok.

## Şema (0156; yalnız ekleme, hepsi boş olabilir)

`trend`: `hero_media_key`, `hero_focal_x`, `hero_focal_y`, `hero_source_kind`, `hero_source_note` (≤300), `hero_license_ref`
(≤200), `hero_ai_provider` (≤60), `hero_ai_model` (≤80). `arilla_app` tablo düzeyi UPDATE zaten var (0010), ek GRANT yok.
Veritabanı kısıtları son savunmadır: odak ikilisi/aralığı, anahtar biçimi, tür listesi, metin uzunluğu/kırpılmış,
kapak yokken kayıt yok, yüklenmiş dosya tür ister ve `legacy_url` olamaz, AI kaydı yalnız `ai_generated` ve ikisi birlikte,
`licensed`/`creator_supplied` hak referansı ister, tür yokken not/hak yok.

| Tür | Zorunlu | Yasak |
|---|---|---|
| `original` | , | AI alanı |
| `licensed` | kaynak notu (sağlayıcı) + hak/lisans referansı | AI alanı |
| `creator_supplied` | üretici notu + kullanım hakkı referansı | AI alanı |
| `ai_generated` | sağlayıcı + model | hak referansı |
| `legacy_url` (yalnız yüklenmemiş kapak) | , | not, hak, AI |

Not ve hak referansı kişi adı içerebilir: **denetim kaydına yazılmaz** (yalnız tür, sağlayıcı/model, `hasLicenseRef`, boyutlar,
odak); satırın kendisinde durur.

## Mevcut kapaklar ve okuma yolu

Hiçbir mevcut satır ve okuma kodu değişmedi: yeni kolonlar NULL iken davranış aynıdır (odak merkez, kaynak kaydı yok).
Geriye dönük doldurma yok. Editör `setTrendCoverSettings` ile eski kapağa `legacy_url` ya da gerçek kaynağı girebilir.
Kapak adresi mevcut düzenleme yollarından (`updateTrendDetails`, `saveTrendEditor`) elle değişirse yüklenmiş kapağın kaydı
(anahtar, odak, kaynak/hak) **temizlenir**, çünkü artık o görsele ait değildir.

## Çakışma, denetim ve yetim nesne

- **Çakışma:** istemcinin formu açtığı andaki `{hero_image_url, hero_media_key}` (`expected`) satır `FOR UPDATE` altında
  karşılaştırılır; uyuşmazsa `conflict` (409). Kaba denetim depoya yazmadan ÖNCE de yapılır.
- **Denetim:** `trends.cover_upload`, `trends.cover_settings`, `trends.cover_clear`; mutasyonla aynı işlemde (yazılamazsa
  değişiklik geri alınır).
- **Yetim nesne:** depo yazımı ile veritabanı işlemi atomik değildir. Önlem: (1) tüm doğrulama/yetki/çakışma denetimi yazımdan önce;
  (2) yazımdan sonra işlem düşerse ya da `conflict` olursa nesne **yalnız bu istek yarattıysa** (HEAD ile ölçülür) ve hiçbir
  trend ona bağlı değilse silinir; (3) yazım doğrulaması, bağlama ve temizlik anahtar başına `pg_advisory_xact_lock` ile
  sıralanır; eşzamanlı aynı-bayt isteği silinen nesneye bağlanmaz (işlem içinde HEAD ile doğrulanır, yoksa yeniden yazılır).
  Silme de başarısız olursa `orphanKey` döner ve uyarı günlüğe yazılır (içerik-adresli, ≤ 2400 px WebP, zararsız).
- Eski kapak nesnesi değiştirmede/kaldırmada **silinmez** (önbellek ve paylaşımlar ona bağlı olabilir). Toplu yetim süpürmesi
  yok (listeleme yetkisi kullanılmaz); gerekirse ayrı, elle çalışan, salt okunur raporlu bir iş olur.

## Testler

Birim (provenans matrisi, odak, boyut/oran, sınırlar, bayrak, gövde sınırlayıcı, Route Handler kapıları) ve **gerçek Postgres +
bellek içi sahte depo** entegrasyonu (yetki, bayrak, başarılı yükleme, reddedilen dosyalar, kaynak kaydı, çakışma, yazım sonrası
çakışmada temizlik, silme hatasında yetim bildirimi, işlem düşmesi, depo hatası, eşzamanlı aynı yükleme, hız sınırı, ayarlar,
kaldırma, mevcut düzenleme yolunda temizlik, veritabanı kısıtları). Gerçek R2'ye yazma **yoktur**; onaylı ortamda elle yapılır.

## Reddedilen alternatifler

Oran başına kırpılmış dosya; presigned yükleme; ayrı medya servisi/`next/image` optimizer; mevcut kapakları otomatik "lisanslı"
işaretlemek (doğrulanmamış iddia); ayrı `media_asset` tablosu (şimdilik gereksiz); yedek anahtarlarını paylaşmak.

## Sonraki iş (yönetim paneli entegrasyonu)

Form: dosya seçimi, kaynak türü + koşullu alanlar, odak noktası (tıklama/sürükleme + sayı/ok tuşu alternatifi), dört oran önizlemesi
(4:5, 7:5, 1:1, 4:3), "Kaynak kaydı yok" rozeti/filtresi; `setTrendCoverSettings` ve `clearTrendCover` server action'ları;
okuma tarafında odak noktasının `object-position` olarak uygulanması. Bayrak açma yalnız R2 token'ı ve staging denemesinden sonra.

## Yönetim arayüzü ve public odak (uygulandı)

- Koleksiyon sayfasında "Kapak görseli" bölümü: dosya seç/yükle (XHR ile ilerleme)/değiştir/kaldır, kaynak türüne göre koşullu alanlar, odak noktası (işaretçi + klavye ok/Shift + sayı alanları), 4:5, 7:5, 1:1, 4:3 canlı önizleme, çakışmada "sayfayı yenile". Liste: "Kaynak kaydı eksik" rozeti ve `?kapak=eksik|var|yok` filtresi.
- Public: `TrendSummary.heroFocal` yalnız özel kapakta (`heroSource = trend`) dolu; kart `--cover-focal` ile `object-position` alır. Odak yoksa merkez (eski davranış). Öncelik değişmedi: özel kapak → kolaj → ürün → yer tutucu. Izgara/oran/tema CSS'i değişmedi.
- Yerel E2E için dosya tabanlı sahte depo (`apps/web/app/lib/cover-storage.ts`): yalnız `TREND_COVER_FAKE_STORAGE_DIR` tanımlıyken ve `NODE_ENV!=production` / üretim dağıtımı değilken; aksi halde yok sayılır (fail-closed).
- Açık: gerçek R2 ile uçtan uca yükleme ve üretimde `TREND_COVER_UPLOAD=on` ayrı onay ister; mobil gerçek cihaz kabulü yapılmadı.

## Duyarlı görsel türevleri (srcset genişlik doğruluğu)

- Mevcut şema yetmedi: master'ın gerçek genişliğini taşıyan kolon yok; depoyu listelemek/HEAD atmak okuma yolunda kabul edilemez. Henüz yayınlanmamış `0156` migration'ına tek kolon eklendi: `trend.hero_media_width INTEGER` (anahtarla birlikte dolu/boş, 1–4096; `trend_hero_media_width_check`). Ayrı migration yok.
- Master en çok 1600 px uzun kenar (büyütme yok, oran korunur); `hero_media_width` = işlenmiş master'ın gerçek genişliği. Türevler yalnız master'dan KESİN dar hedefler için üretilir: 480 (master > 480), 960 (master > 960). Türev genişliği hedefe eşittir.
- `srcset` yalnız üretilen dosyaları ve her birinin gerçek genişliğini bildirir: 1600 px master `480w, 960w, 1600w`; 1200 px `480w, 960w, 1200w`; 800 px dikey `480w, 800w`; 480 px ve altı (ya da genişlik bilinmeyen eski/dış kapak) `srcset`siz tek `src`.
- Kaldırma/dış URL değişimi `hero_media_width`'i de boşaltır (`HERO_RECORD_CLEARED`). Türev 404 olursa `FallbackImage` önce master `src`ini dener.
- Depolama: kapak başına master + ≤2 türev (örnek 1600 px: ~%25 ve ~%8 boyutunda). Eski nesneler değişimde silinmez; yükleme başarısız/çakışırsa bu isteğin yarattığı master ve türevler silinir.

## Gerçek R2 entegrasyon testi (2026-12-20, test kovası)

Ortam: izole scratch DB, ayrı `next dev` (sahte depo kapalı), `manicepte-media-test` kovası (varsayılan jurisdiction, Doğu Avrupa konum ipucu; endpoint `<hesap>.r2.cloudflarestorage.com`), yalnız bu kovaya yetkili 1 günlük `Object Read & Write` token'ı, public adres `r2.dev` (yerel/üretim dışı). Üretim kovası, yedek kovası, ana yerel DB ve VPS'e dokunulmadı.

- Yönetim panelinden 1800×1200 JPEG yüklendi (odak 30/60, kaynak: lisanslı). Kovada tam üç nesne: master `trends/t<id>/<sha32>.webp` (1600×1067) ile `-480.webp` ve `-960.webp`.
- HTTP (public URL, her üç nesne): `200`, `Content-Type: image/webp`, `Cache-Control: public, max-age=31536000, immutable`, ETag var. Gerçek piksel genişlikleri 480, 960, 1600; boyutlar artan. `cf-cache-status` yok: `r2.dev` CDN önbelleği göstermez, özel alan adında ayrıca bakılmalı.
- DB: `hero_image_url` (https), `hero_media_key`, `hero_media_width=1600`, odak 0,3/0,6, kaynak `licensed`, hak referansı kayıtlı.
- Public Trendler (gerçek ağ, önbellek kapalı): `srcset` `480w, 960w, 1600w`; 390@2x ve 1440@1x'te 480, 1440@2x'te 960 seçildi (yalnız seçilen aday indirildi); `object-position: 30% 60%`; görsel yüklendi.
- Aynı görsel yeniden yüklendi: yeni nesne yok (üç nesne kaldı), anahtar/URL/`updated_at` aynı.
- Geçersiz secret: 502 `storage_unavailable` iletisi ("Görsel depoya yazılamadı"), DB satırı değişmedi, kovada yeni nesne yok.
- Temizlik: yalnız bu testin oluşturduğu üç nesne silindi (kova testten önce boştu, sonra boş). Secret değerleri hiçbir günlükte/kanıtta geçmedi.
- Doğrulanmayanlar: özel alan adında CDN önbelleği (`cf-cache-status`), üretim kovası/alan adı, gerçek fotoğraf boyutları (test görseli düz renkli: nesneler yalnız 470 B / 1,4 KB / 3,4 KB), nesne üstverisinin S3 `HEAD` ile okunması (test aracı `HEAD`te hata verdi; HTTP başlıkları doğrulandı, `x-amz-meta-sha256` doğrulanmadı).
- Üretim açılışı için kalan: medya kovasına bağlı yeni kovaya-sınırlı token, `web.env`'e dört değer ve `TREND_COVER_UPLOAD=on`; sonra gerçek ilk kapakla `media.manicepte.com` üzerinde başlık ve önbellek kontrolü.

## Kapanış (üretim)

- PR #672 (`accdb78`) birleşti, deploy #573 başarılı; migration 0156 uygulandı ve şema doğrulaması geçti.
- Üretimde `manicepte-media` kovasına sınırlı, 90 gün TTL'li `Object Read & Write` Account API Token'ı tanımlı (VPS IPv4 çıkışına IP kısıtlı); `TREND_COVER_UPLOAD=on`; tüm servisler healthy.
- İlk özgün AI kapağı (Kuru Ciltlere Son, trend 1) yönetim panelinden yüklendi, public Trendler sayfasında görsel olarak doğrulandı.

### Üretim ölçümleri (salt okunur kabul, `r2-accept.sh`)

Trend 1 (`kuru-ciltlere-son`), kaynak `ai_generated`, sağlayıcı OpenAI / ChatGPT Image Generation, `TREND_COVER_UPLOAD=on`.

| Nesne | Boyut (px) | Bayt | HTTP | Tür | Cache-Control | CDN (1. / 2. istek) |
|---|---|---|---|---|---|---|
| master | 1536×1024 | 87052 | 200 | WebP | `public, max-age=31536000, immutable` | HIT / HIT |
| `-480` | 480×320 | 13194 | 200 | WebP | aynı | MISS / HIT |
| `-960` | 960×640 | 35422 | 200 | WebP | aynı | MISS / HIT |

- Master görselin 1536×1024 çözünürlüğü ve 3:2 oranı korunarak WebP formatında yeniden kodlandı (1600 px üst sınırının altında olduğu için büyütme/küçültme yok); türevler de oranı korudu. `hero_media_width` master genişliğiyle uyumlu, `srcset` yalnız üretilen üç dosyayı listeler.
- DB: metadata tutarsızlığı 0 (url–key uyumu, anahtar deseni, kısıtlar; tüm trendlerde yetim/eksik alan sayıları 0).
- Denetim: `trends.cover_upload` olayı ID 413; `after.heroMediaKey` satırdaki anahtarla eşleşti.
- Sağlık: web healthy, yeniden başlatma 0, `/api/health` 200, kapakla ilgili hata eşleşmesi 0; diğer tüm servisler healthy.
- Kapatılan eski açık madde: özel alan adında CDN davranışı artık ölçüldü (master ilk istekte HIT; türevlerde ilk istek MISS, ikincisi HIT: beklenen soğuk başlangıç).
- Hâlâ doğrulanmayan: `x-amz-meta-sha256` nesne üstverisinin S3 `HEAD` ile okunması; eski `web.env` yedeklerinin silinmesi (elle, listelenip onaylandıktan sonra).
- Belirleyici kural değişmedi: eski nesneler değiştirmede silinmez; yetim nesne temizliği ayrı bir iştir (yeni karar gerekir).
- Operasyon script'leri yeniden kullanılır: `r2-keys.sh` (`MODE=preflight|keys|flag-on|flag-off|rollback`; yalnız `web` yeniden oluşturulur, anahtarlar gizli girilir, SDK gerektirmeyen SigV4 yetki sınaması) ve `r2-accept.sh` (salt okunur kabul). Token yenileme hatırlatması **19 Şubat 2027**, son geçerlilik 19 Mart 2027; adımlar `docs/ops.md`'de.
