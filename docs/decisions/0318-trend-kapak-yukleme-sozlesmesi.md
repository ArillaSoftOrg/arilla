# 0318: Trendler editoryal kapak yükleme altyapısı: teknik sözleşme

Durum: **taslak (yalnız sözleşme; uygulama, migration ve dağıtım yok).** Dayanak: 0077 (kapak önceliği),
0316 (editoryal tasarım, §7 mağaza görseli kapak sayılmaz), 0062 (medya deposu), 0317 (sınıflandırma).

## Karar özeti

1. **Master görsel 3:2**, diğer oranlar (4:5, 7:5, 1:1, 16:9, 4:3, 1.91:1) çalışma anında `object-fit: cover` +
   `object-position` (odak noktası) ile türetilir. Sunucuda oran başına kırpma dosyası ÜRETİLMEZ.
2. **Odak noktası ayarlanabilir:** `x`,`y` ∈ [0,1], varsayılan merkez (0,5; 0,5).
3. **Mevcut R2 + `image-pipeline` yeniden kullanılır.** Yeni servis, kuyruk veya bağımlılık yok.
4. **Sıra:** özel kapak → otomatik ürün kolajı → tek ürün → yer tutucu (0316 ile aynı; değişmez).
5. **Kaynak ve lisans kaydı zorunlu** (yükleme anında); mağaza ürün görseli özel kapak olarak yüklenemez.
6. **Izgara ve kart oranları değişmez** (12 sütun, `triple` 4/5, `pair-wide` 7/5, `pair-narrow` 1/1, besleme 4/3).

## 1. R2 yetkilendirme (en kritik açık karar)

Bugün: web yalnız `R2_PUBLIC_BASE_URL` okur; yazma anahtarları (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`) yalnız `media:import-blog` betiğinde (elle, yerel) kullanılır.
Yedek deposu (`backup.env`, `R2_BACKUP_BUCKET`) **ayrı hesap/anahtardır; yeniden kullanılamaz**.

Önerilen:
- Medya kovası için **yeni, kovaya ve `PutObject/HeadObject/DeleteObject` eylemlerine kısıtlı R2 API token'ı**
  (listeleme yok, yedek kovasına erişim yok). Değeri yalnız `web.env`'e girer (sunucuda, depoya asla).
- Yazma yetkisi yalnız **yönetim sunucu eylemi/rotası** içinde kullanılır: oturum + `admin` rolü doğrulaması,
  CSRF/Origin denetimi, `api_usage` gerekmez (model yok). Genel sayfa kodu `ObjectStorage.put`'u import etmez.
- Anahtarlar tanımsızsa yükleme **kapalıdır** (`readStorageConfig` zaten adla hata verir); form "yükleme
  yapılandırılmamış" gösterir, mevcut URL alanı çalışmaya devam eder. Bayrak: `TREND_COVER_UPLOAD=on`
  (varsayılan kapalı), yalnız anahtarlar varsa anlamlı.
- Tarayıcıdan R2'ye doğrudan (presigned) yükleme **yapılmaz**: sunucu içeriği `processImage` ile doğrulayıp
  yeniden kodlamadan hiçbir bayt kalıcılaşmaz (SVG/EXIF/dev boyut reddi mevcut boru hattında).
- Geri alma: bayrak kapatılır; yüklenmiş nesneler içerik-adresli ve değişmezdir, kalır (silme ayrı, elle).

Açık: token'ı kim oluşturacak/döndürecek (Cloudflare hesabı sahibi). Bu karar kullanıcıdadır.

## 2. Yükleme yolu ve boyut sınırları

- Mevcut sınırlar: kaynak ≤10 MB, ≤50 MP, uzun kenar ≤2400 px, çıktı WebP q82 (AVIF isteğe bağlı), format
  allowlist (JPEG/PNG/WebP/AVIF), SVG yok.
- **Sunucu eylemi sınırı 4,5 MB**, Caddy `request_body max_size 6MB`. 3:2 master için tipik 3000×2000 JPEG bu sınırı
  aşabilir. Karar: yükleme **Route Handler** (`multipart`, kendi `Content-Length` üst sınırı 6 MB) VEYA istemci
  tarafı yeniden boyutlandırma. Önerilen: Route Handler, sınır 6 MB (Caddy ile hizalı); Caddy değişmez.
  Daha büyük dosya net hatayla reddedilir (gizli kırpma yok).
- Master: oran 3:2'den ±%2 sapabilir (aksi hâlde "oran uyarısı", reddedilmez); en az 1200×800, en çok 2400 px uzun kenar.
  Küçültme var, **büyütme yok** (mevcut boru hattı).
- Anahtar: `trends/<trend-slug>/<sha256[0:32]>.webp`: **yeni `trends` ad alanı** `MEDIA_NAMESPACES` ve `KEY_PATTERN`'e
  eklenir (tek satır + test). Önbellek `public, max-age=31536000, immutable`.
- Duyarlı varyantlar (srcset): ilk aşamada **yok**; tek master (≤2400 px). `next/image` yerine mevcut
  `FallbackImage` korunur. Varyantlar ayrı karardır (maliyet/fayda ölçülünce).

## 3. Şema (minimum, additive, tek migration; CLAUDE.md kural 14)

`trend` tablosu `hero_image_url` **değişmez ve kaynak gerçek olmaya devam eder** (okuma yolu ve OG/JSON-LD buna bağlı).
Yeni **nullable** kolonlar:

| Kolon | Tür | Kısıt |
|---|---|---|
| `hero_focal_x`, `hero_focal_y` | `real` | NULL = merkez; ikisi birlikte dolu/boş; `0 ≤ v ≤ 1` CHECK |
| `hero_source_kind` | `text` | NULL ya da `original`, `licensed`, `ai_generated`, `creator_supplied`, `legacy_url` |
| `hero_source_note` | `text` | ≤ 300 karakter; kaynak/lisans ya da yaratıcı adı |
| `hero_license_ref` | `text` | ≤ 200; lisans/izin belgesi referansı, URL olabilir |
| `hero_media_key` | `text` | NULL ya da `isValidMediaKey`; yüklenen master'ın anahtarı |

- **Yükleme ile gelen kapak** için `hero_source_kind` ve `hero_source_note` zorunlu (uygulama doğrulaması + yükleme
  yolunda NOT NULL denetimi). Veritabanı CHECK: `hero_media_key IS NULL OR hero_source_kind IS NOT NULL`.
- `hero_image_url` yükleme sonrası `R2_PUBLIC_BASE_URL + key` olarak yazılır (tek okuma yolu, 0077 değişmez).
- Güncelleme izni: `GRANT UPDATE (hero_focal_x, …)` yalnız `arilla_app`'e (0154 örüntüsü). Denetim: mevcut
  `trends.update` denetim kaydı yeni alanları da kapsar (yalnız alan adları ve değişim; dosya içeriği yok).
- Ayrı `media_asset` tablosu **şimdi yok** (gereksiz). Bir görsel birden çok trendde kullanılacaksa sonra eklenir.
- `docs/schema.sql` ve `packages/db` Drizzle şeması aynı değişiklikle güncellenir (kural 5); Python'a dokunulmaz.

## 4. Mevcut kapakların uyumluluğu

- `hero_image_url` dolu eski satırlar **olduğu gibi çalışır**; yeni kolonlar NULL kalır → odak merkez, kaynak "bilinmiyor".
- **Geriye dönük doldurma yok** (üretim verisini tahminle etiketlemek yanlış kayıt olur). Yönetim listesinde
  "Kaynak kaydı yok" rozeti ve filtre ile editör tek tek tamamlar. `legacy_url` değeri yalnız editör seçerse yazılır.
- Mevcut kapakların **oranı bilinmez** (3:2 olmayabilir): çalışma anı `cover`+odak merkez zaten bugünkü davranıştır; yeni
  görünüm farkı oluşmaz. Üretim kapak sayısı ve host dağılımı uygulamadan ÖNCE salt okunur sayılır (yalnız toplulaştırılmış).
- Dış (üçüncü taraf) `hero_image_url` hâlâ girilebilir (mevcut doğrulama: https, ≤2048, kimlik bilgisi yok); yeni
  yükleme yolu bunun yerine geçmez, yanında durur. Mağaza görseli kapak yasağı (0316 §7) için kural: kaynak türü
  `merchant` yoktur; yüklenen dosya yeniden kodlandığı için mağaza URL'si taşınmaz.
- Okuma: `resolveTrendHero` ve `trendCoverKind` aynı; yalnız odak noktası `object-position` olarak geçirilir
  (`coverImage` stili, satır içi CSS değişkeni; kolaj etkilenmez).

## 5. Sunum (uygulama aşamasında, bu sözleşmenin kapsamı dışında ayrıntı)

- Özel kapakta `object-fit: cover; object-position: calc(x*100%) calc(y*100%)`; kolajda/ürün kapağında değişiklik yok.
- Yönetimde 4 oran önizlemesi (4:5, 7:5, 1:1, 4:3) ve odak noktasını tıklayıp sürükleme; erişilebilir alternatifi
  (iki sayı girişi/ok tuşları).
- OG görseli: 1.91:1 için odak noktalı kırpma sunucuda `processImage` ile üretilebilir; ayrı karar.

## 6. Güvenlik, gizlilik, KVKK

- Yüklenen dosya yönetici içeriğidir (kullanıcı görseli değil); EXIF/GPS yeniden kodlamayla düşer.
- Günlük/analitikte dosya adı, kaynak notu, lisans referansı yok (kişisel veri olabilir).
- Yükleme başına denetim satırı: aktör, trend, anahtar, boyut; içerik yok.
- Yönetici başına hız sınırı (örn. saatte 30 yükleme) ve içerik-adresli dedup ile kötüye kullanım sınırlı.
- CSP `img-src https:` zaten izinli; yeni üçüncü taraf yok (özel alan adı `R2_PUBLIC_BASE_URL`).

## 7. Test ve kabul (uygulama için)

Birim: anahtar/ad alanı, odak değer doğrulama, kaynak zorunluluğu. Entegrasyon: yükleme → `hero_image_url`/anahtar
tutarlılığı (sahte `ObjectStorage`). Gerçek R2'ye yazma yalnız onaylı staging/üretimde, elle.
Gerçek tarayıcı: 390/820/1440, açık/koyu, dört oranda odak noktası; yönetim formu.

## 8. Reddedilen alternatifler

- Oran başına kırpılmış dosya üretmek: depolama ve tutarsızlık; çalışma anı `cover` yeterli.
- Presigned doğrudan yükleme: sunucu doğrulaması atlanır.
- Ayrı medya servisi/CDN dönüştürücü, `next/image` optimizer: gereksiz bağımlılık; ilk aşamada tek master.
- Mevcut kapakları otomatik "lisanslı" işaretlemek: doğrulanmamış iddia.

## Açık kararlar (kullanıcı)

1. R2 yazma token'ı: yeni kısıtlı token ve sahibi (§1).
2. Yükleme yolu: Route Handler 6 MB (önerilen) mi, istemci tarafı küçültme mi (§2).
3. Kaynak türü listesi ve lisans alanının zorunluluk düzeyi (§3).
4. Üretimdeki mevcut kapak sayımı için salt okunur komut onayı (§4).
