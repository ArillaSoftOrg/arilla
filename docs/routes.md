# URL yapısı ve sitemap

URL'ler geri alınamaz. Sonradan değiştirmek hem paylaşılmış linkleri hem SEO
sıralamasını kırar. Bu dosya kod yazılmadan önce kesinleşir.

## Namespace kararı

Kök dizin üç şey için yarışıyordu: creator profilleri, ürün sayfaları ve
yapıştırılan link öneki. Karar:

| Yüzey | Önek | Gerekçe |
| --- | --- | --- |
| Creator | `/@handle` | Instagram ve TikTok'tan tanıdık, kökü boşaltır |
| Ürün | `/urun/...` | Açık, SEO dostu |
| Link öneki | kök catch-all | Paylaşılabilirlik için en kısa hali gerekiyor |
| Takip bağlantısı | `/<slug>` (tek parça) | Yönetimden tanımlanan kısa adres (`/ig`, `/arda`); karar 0115. 302 yönlendirir, sistem rotaları rezerve, tanımsız tek parçalı yol eski link-öneki davranışına düşer |

Rezerve slug listesi tutulur: `ara`, `urun`, `kategori`, `marka`, `alternatif`,
`trend`, `firsatlar`, `kesfet`, `gecmis`, `alarmlar`, `kaydettiklerim`, `git`,
`api`, `panel`, `yonetim`, `hesap`, `giris`, `hakkinda`, `gizlilik`, `kosullar`,
`cerez`, `iletisim`, `kvkk-aydinlatma`, `affiliate-aciklamasi`, `sirket-bilgileri`,
`kullanim-kosullari`, `cerez-politikasi`, `davet`, `sss`.

## Kayıt duvarı

Duvar rotaya göre değişir. Genel bir kural değil, rota bazlı bir politikadır.

| Rota | Duvar |
| --- | --- |
| `/urun/`, `/kategori/`, `/alternatif/`, `/trend/`, `/trendler`, `/firsatlar` | **Yok.** Arama motorundan gelinen sayfalar |
| `/@handle` ve creator koleksiyonları | **Yok.** Büyüme döngüsünün ilk halkası |
| `/?q=`, `/?s=` — arama turu ve sohbet ana sayfada (karar 0176, 0204; `/ara` 308 ile `/`; `/sohbet` 404) | **Var.** İlk 2-3 sorgu serbest, sonrasında modal |
| Kaydetme, alarm, geçmiş, beden profili | **Var.** Zaten hesap gerektiren şeyler |

Modal sonuçların üstüne gelir, sonuçlar arkada durur. İçerik HTML'de kaldığı
için tarayıcı ve arama motoru görür; duvar güvenlik değil sürtünmedir.

**SEO sayfalarında modal asla gösterilmez.** Google, arama sonucundan gelen
ziyaretçiyi karşılayan araya girici modalları mobilde cezalandırır.

Modal metni kaydolmayı engel değil kazanç olarak sunar: "Hesabın yok mu?
Ücretsiz kaydol, bu sonuçları senin için saklayalım."

## Rotalar

### Genel

```
/                          Ana sayfa. Arama kutusu + görsel yükleme.
/?q=...                    Arama turu (karar 0176, 0204; eski /ara?q= ve /sohbet?q=). Netleştirme çubuğu burada.
/ara/gorsel                Eski görsel arama sonucu; karar 0091: kalıcı olarak `/`ye yönlendirilir (görsel artık sohbet mesajının ekidir)
/?q=...&g=1[&n=..]        Misafir sohbeti (girişsiz ana sayfa gönderimi, karar 0204; /sohbet/misafir 308 ile buraya). noindex
/?s=<id>                  Konuşmalı keşif (karar 0074, 0204; /sohbet/<id> 308 ile buraya). Giriş gerekli, noindex; CHAT_DISCOVERY_ENABLED kapalıyken 404; CHAT_LINK_ENABLED ile mesajdaki ürün linki sohbette çözülür (karar 0090)
/urun/<slug>               Ürün sayfası: karşılaştırma, fiyat geçmişi, alternatifler
/git/<clickId>             Merchant'a çıkış. 302. Attribution burada yazılır.
```

Fiyat geçmişi ayrı sayfa değil, ürün sayfasının bir bölümüdür. Ayrı sayfa hem
SEO değerini böler hem kullanıcıyı gereksiz bir tıklamaya zorlar.

### Yasal / bilgi (Faz 6)

```
/gizlilik                  Veri kullanımı - taslak, hukukçu onayı bekliyor
/kosullar                  Kullanım koşulları - taslak, hukukçu onayı bekliyor
/cerez                     Çerez politikası, envanter ve tercih formu (#tercihler)
/abonelik-iptali           Pazarlama e-postası iptali (token'lı, girişsiz, noindex). GET değiştirmez (0048)
/iletisim                  İletişim formu + e-posta kanalı; /geri-bildirim ile aynı yazma yolu (feedback, kind=contact), ürün kapısı dışında (karar 0061)
/sss                       Sıkça sorulan sorular; içerik apps/web/app/sss/faq-content.ts, FAQPage yapılandırılmış verisi (karar 0061)
/geri-bildirim             Geri bildirim formu; anonim ve girişli, ürün kapısı dışında (karar 0045)
/anket/<slug>             Yayındaki form / anket; hedef kitle public, giriş ya da erken erişim; ürün kapısı dışında, noindex (karar 0058)
/kvkk-aydinlatma           KVKK aydınlatma metni (karar 0038)
/affiliate-aciklamasi      Affiliate açıklaması (karar 0038)
/sirket-bilgileri          Şirket bilgileri - yalnızca doğrulanmış alanlar (karar 0038)
/kullanim-kosullari        Kalıcı yönlendirme (308) -> /kosullar
/cerez-politikasi          Kalıcı yönlendirme (308) -> /cerez
```

Karar 0038: hukuk paketi `/kullanim-kosullari` ve `/cerez-politikasi`
adlarını önerdi; canlı ve sitemap'teki `/kosullar` ve `/cerez` korunur, yeni
adlar yalnızca `next.config.ts` yönlendirmesidir. Yönlendirmeler sitemap'e
girmez.

`/hakkinda` ve `/sss` yazıldı (`STATIC_PAGES` ve footer'da). `/iletisim`
Faz 8.1'de e-posta sayfası olarak eklendi, karar 0061 ile forma dönüştü;
telefon/adres uydurulmadı.

### Keşif

```
/kesfet                    Herkese açık koleksiyonlar ve creator vitrinleri
/trend/<slug>              (ertelendi) 'yaz-trend-parfumleri' — dönemlik trend_snapshot, dönem boyunca SABİT
/trend                     (ertelendi) Tüm dönemlik listeler
/trendler                  Editoryal ürün koleksiyonları (karar 0077); `trend` tablosu
/trendler/<slug>           'kuru-ciltlere-son' — kısa kapak + ürün ızgarası, makale yok
/firsatlar                 Fiyatı düşenler, günlük üretilir
/kategori/<path>           Kategori sayfası
/marka/<slug>              Marka sayfası
/alternatif/<product-slug> "X'e benzer daha uygun fiyatlı ürünler"
```

`/kesfet` iki tür içerik gösterir:

1. **Açıkça paylaşılmış içerik** — creator koleksiyonları ve `is_public`
   işaretli listeler. Sahibi görünür.
2. **İsimsiz keşifler** — "diğer kullanıcıların bulduğu ürünler". `public_find`
   tablosundan `source = 'organic'` kayıtlar. Hiçbir kullanıcı adı, avatarı
   veya profili gösterilmez.
3. **Bugün öne çıkanlar** — soğuk başlangıç için elle seçilmiş havuz
   (`source = 'curated'`). Günlük 20 ürünlük rotasyon, `discovery_slot`
   tablosundan.

İkinci tür üç korumayla sınırlıdır: kategori `is_discoverable` olmalı, ürün en
az birkaç farklı kullanıcı tarafından bulunmuş olmalı, ve zaman damgası
bulanıklaştırılır ("bu hafta", "7 saat önce" değil). Kullanıcı `/hesap`
altından tamamen dışında kalabilir.

İç giyim ve mahrem ürün kategorileri (örn. `ic-giyim`) bu akışa hiç girmez;
Süpermarket ve Petshop ise `is_discoverable = false` olduğu için aynı şekilde
dışarıda kalır (bkz. `docs/decisions/0023`).

### Soğuk başlangıç ve etiket dürüstlüğü

Platform kullanıcısı yokken ızgara elle seçilmiş ~300 ürünlük bir havuzdan
doldurulur, günde 20 ürün dönecek şekilde.

**Etiket içerikle uyumlu olmak zorundadır.** Seçilmiş ürünler "diğer
kullanıcıların bulduğu" başlığı altında gösterilmez — kimse bulmamıştır ve bu
yanıltıcı ticari uygulamadır. Doğru başlıklar: "Bugün öne çıkanlar", "Keşfet",
"Editörün seçtikleri". Aradığımız canlılık hissi başlıktan değil, ızgaranın
dolu ve ürünlerin iyi olmasından gelir.

"Kullanıcıların bulduğu" bölümü ayrı bir bölüm olarak, gerçek veri eşiği
geçtiğinde açılır. Elle kapatma gerekmez: organik kayıtlar arttıkça curated
payı kendiliğinden düşer.

Havuz seçim kriterleri: temiz ve yüksek çözünürlüklü fotoğraf (ızgara tamamen
fotoğraftan ibarettir, kötü fotoğraf tümünü ucuz gösterir), iyi fiyat konumu,
dengeli kategori dağılımı, stokta olma.

Bu akışın ikinci faydası: creator henüz yokken bile site canlı görünür, boş
platform sorununu hafifletir.

### Creator

```
/@<handle>                     Creator vitrini
/@<handle>/<collection-slug>   Tek koleksiyon
/panel                         Creator dashboard (auth)
/panel/koleksiyonlar
/panel/kazanc
/panel/baglantilar             Affiliate hesap bağlama
```

### Kullanıcı (giriş gerekli)

```
/kaydettiklerim            Favoriler
/alarmlar                  Fiyat düşüşü, yeniden stok ve beden alarmları
/gecmis                    Son gezilenler. Silme düğmesi zorunlu.
/hesap                     Beden profili, rıza tercihleri, arama hakları ve davet linki, veri silme
/davet/<kod>               Davet linki (0047). Kod: eski 8 karakterli ya da `YS-49577` (0067). Kodu httpOnly çereze yazar, girişe yönlendirir. noindex, modal yok.
/giris?next=/yol           E-posta bağlantısı isteme. `next`: giriş sonrası dönüş (yalnızca göreli yol)
/giris/dogrula?token=...   Onay sayfası (GET yan etkisiz). Token formun POST'unda tüketilir. Tek kullanımlık, 15 dk.
/giris/eposta              E-posta + şifre ile giriş (0150). `?durum=` doğrulama/sıfırlama sonuçlarını taşır. noindex. SMTP/Argon2id hazır değilse seçenek ve eylemler kapalı.
/giris/kayit               E-posta + şifre ile kayıt (e-posta + şifre; ad alanı yok). Hesap yalnızca e-posta doğrulanınca açılır. noindex. Erken erişim CTA'sı `/giris?next=%2Ferken-erisim&kayit=1` ile gelir; "E-posta ile devam edin" buraya, "Giriş yap" `/giris/eposta`'ya gider.
/giris/eposta-dogrula?token=...  Doğrulama onay sayfası (GET yan etkisiz). Token formun POST'unda tüketilir; hesap + oturum burada açılır. Tek kullanımlık, 15 dk. `no-referrer`.
/giris/sifre-unuttum       Şifre belirleme/sıfırlama bağlantısı iste. Yanıt hesabın varlığını belli etmez.
/giris/sifre-sifirla?token=...   Yeni şifre formu (GET token'ı tüketmez, yalnız geçerliliğine bakar). Tek kullanımlık, 30 dk. Tüm oturumlar kapanır; oturum açılmaz. `no-referrer`.
/hesap/oturumlar           Açık oturumlar: tek tek, diğerleri ya da tümü (bu cihaz dahil) sonlandırılır. Kritik işlem son 1 saatte giriş ya da mevcut şifre ister (karar 0370). noindex.
/hesap/sifre               Güvenlik (karar 0378): oturum bağlantısı, hesap silme ve şifreni değiştir (bu oturum dışındakiler kapanır) ya da, şifresi olmayan hesap için, e-postaya şifre belirleme bağlantısı iste. Personel ve e-postasız hesaplarda şifre bölümü yoktur.
/hesap/ligim               Lig, görevler, başarımlar ve ManiPuan (karar 0381, 0375, 0382). Bayrak kapalıyken 404. noindex.
```

`/hesap` altında gezinme geçmişini ve hesabı silme seçenekleri gerçekten
çalışmalıdır. KVKK gereği, arayüzde var görünüp arkada silmemek ihlaldir.

### Yönetim (rol gerekli)

Menü (Y4-B1) operatörün işine göre on gruptur; bir satır birden çok sayfayı sayfa içi sekmelerle
toplayabilir. Adresler ve yetenekler değişmez. `/yonetim/lig` aktif menüde değildir; sayfası durur.

Önceki sürümde tamamen eksikti.

```
/yonetim                   Genel bakış: yalnızca gerçek sayılar (kuyruk, eşleşmemiş
                           teklif, mağaza, koşu, link/görsel akışı, model maliyeti)
/yonetim/eslestirme        match_candidate kuyruğu. Onayla / reddet (nedenli). Filtreler.
/yonetim/eslestirme/gecmis İnsan kararları: inceleyen, neden
/yonetim/sozluk            lexicon düzenleme (sayfalı, silme onaylı)
/yonetim/magazalar         Mağaza listesi: teklif sayıları, son koşu, son başarı
/yonetim/magazalar/<slug>  Ayrıntı, koşu geçmişi, veri toplamayı aç/kapat (yalnızca admin)
/yonetim/ingest            ingest_run geçmişi ve hatalar (salt okunur, "çalıştır" yok)
/yonetim/katalog/urunler   Ürün arama (id/GTIN/başlık) + birleşik filtreler (mağaza, marka,
                           kategori, sınıflandırma, güven, fiyat, görsel, güncellik); ?urun=<id> sağ panel
/yonetim/katalog/siniflandirma  Sınıflandırma izleme (karar 0133): kontrol noktası, koşular, açık kuyruk; salt okunur
/yonetim/katalog/urunler/<id>  Teklifler, varyant barkodları, adaylar, fiyat istatistiği
/yonetim/katalog/teklifler Eşleşmemiş / pasif / bayat teklifler
/yonetim/arama/tani        Arama tanısı: gerçek boru hattı, salt okunur
/yonetim/arama/link        link_resolution_request durumları ve hata kodları
/yonetim/arama/gorsel      image_upload durumları (görsel gösterilmez)
/yonetim/takip-baglantilari      Kısa adresler: ad, slug, hedef, kaynak, kampanya, açık/kapalı; günlük ve saatlik tıklama sayacı, tarih aralığı (yalnızca yönetici, karar 0115)
/yonetim/takip-baglantilari/<id>  Ayrıntı: istatistik, düzenleme, kopyalama, aç/kapat
/yonetim/seo               İç SEO tanısı (Search Console değil)
/yonetim/islemler          Sistem sağlığı: tüm işletim bulguları (yalnızca admin, 0055)
/yonetim/islemler/isler    İş koşuları geçmişi, job_run (yalnızca admin, 0055)
/yonetim/kullanicilar      Kullanıcı araması (kısmi, denetimli) + özet liste (keyset, filtreli, maskeli); yalnızca admin (0049)
/yonetim/kullanicilar/<id> Hesap ayrıntısı, sekmeler ?sekme=profil|aktivite|izinler|oturumlar|aramalar|affiliate|denetim; tıkla-göster iletişim (taze giriş)
/yonetim/denetim           admin_audit_event, salt okunur (yalnızca admin)
/yonetim/mesajlar          Gelen kutusu: iletişim ve geri bildirim mesajları; durum/öncelik filtresi ve triyajı (denetlenir), görüntüleme denetlenir (yalnızca admin, 0061, 0086)
/yonetim/lig               Lig ve ManiPuan raporu; sorun bildirimi ve geri bildirim onayı, davet durdurma (yalnız admin, 0382)
/yonetim/ai-geri-bildirim  AI geri bildirimleri: sohbet oyları, nedenler, yorumlar, eğilim; sohbet metni yok, görüntüleme denetlenir (yalnızca admin, 0079)
/yonetim/ai-geri-bildirim/[messageId]  Tek oy ayrıntısı (yalnızca admin, 0079)
/yonetim/erken-erisim      Erken erişim: başvuru listesi (salt okunur, imleçli) ve sayaç; platform dışı sayı gerekçeyle, denetlenir (yalnızca admin, 0065, 0086)
/yonetim/kampanyalar       Pazarlama e-postası kampanyaları: taslak, test, gönderim (yalnızca admin, 0048)
/yonetim/kampanyalar/<id> Düzenleme, önizleme, uygun alıcı sayısı, test, onaylı gönderim, durum
/yonetim/formlar          Form / anket merkezi: liste, yeni form, aç/kapat (yalnızca admin, 0058)
/yonetim/formlar/<id>     Düzenleme, yayın, paylaşım bağlantısı
/yonetim/formlar/<id>/sonuclar  Özet sayılar, seçenek dağılımı, metin yanıtları
/yonetim/ai                AI operasyonları: işlem × model çağrı, token, tahmini maliyet, sağlayıcı tavanı, arama hakkı kotası, sohbet sayıları (içerik yok); ?gun=1|7|30 (yalnızca admin, 0085)
/yonetim/yolculuk          Kullanıcı yolculuğu: kayıt/giriş, rıza oranları, kimliksiz arama, rızalı huni örneklemi (5'ten az kişi gizli), fiyat alarmı, davet, bonus (yalnızca admin, 0085)
/yonetim/veri-zekasi      Veri zekâsı: toplama denetimi, olay hacmi, anonim veri setleri, kalite raporu, dahili dışa aktarım (yalnızca admin, 0103; üretim/dışa aktarım hukuki bayrağa bağlı)
/yonetim/trafik            Site trafiği (GA4 Data API, rızalı örneklem): kullanıcı, oturum, görüntüleme, etkileşim, eğri, kanal, kaynak, sayfa, cihaz, ülke/bölge (5 altı birleşik); 7/28/90 gün ve özel aralık (yalnızca admin, 0087)
/yonetim/affiliate         Affiliate: mağaza/yüzey/kanal/gün çıkış toplamı, kapsam; dönüşüm ve gelir dış entegrasyon bekliyor (yalnızca admin, 0085)
/yonetim/trendler          Trend yönetimi: durum, görünürlük, öne çıkarma, sıra; gerekçe + taze giriş, denetlenir (yalnızca admin, 0086)
/yonetim/ayarlar           Etkin yapılandırma: bayrak, kota, tavan; salt okunur, sır değerleri gösterilmez (yalnızca admin, 0086)
/yonetim/eposta           E-posta ayarları: ekibe bildirim, ziyaretçiye onay, fiyat alarmı ve pazarlama gönderimi anahtarları (denetlenir) ve şablon önizlemesi (yalnızca admin, 0222)
/yonetim/trend             (ertelendi) trend_snapshot yayınlama onayı
```

Tek kabuk (`app/yonetim/layout.tsx`), tek yetki kapısı: her sayfa ve server
action `requireCapability(<yetenek>)` çağırır, core mutasyonu aynı yeteneği
ikinci kez denetler (docs/decisions/0039). Anonim → `/giris`, girişli ama
yetkisiz → 404. Rol → yetenek haritası: `packages/core/src/admin/capabilities.ts`.
Her mutasyon `admin_audit_event`'e aynı işlemde yazılır. Faz 2–7 ekranları:
docs/decisions/0041.

`/yonetim/eslestirme` MVP'de gereklidir. Eşleştirme kuyruğunu onaylayacak bir
ekran olmadan katalog kalitesi yönetilemez.

### İç uçlar

```
/api/cron/trigger-alerts            VPS cron. CRON_SECRET ile korunur.
/api/cron/generate-discovery-slots  VPS cron, gece yarısı. CRON_SECRET.
/api/cron/marketing-campaigns       GitHub Actions, 15 dk. Kampanya partisi. CRON_SECRET (0048).
/api/email/unsubscribe             RFC 8058 tek tık iptal (POST, token). GET → /abonelik-iptali.
/api/health                        Canlılık (0109): süreç ayakta mı; bağımlılığa dokunmaz. Docker HEALTHCHECK, dış izleme.
/api/health/ready                  Hazırlık (0109): DB SELECT 1 + Redis PING, 200/503. Yalnızca iç ağ; Caddy dışarı açmaz.
```

`/yonetim/sozluk` ürünün en çok bakım gören ekranı olacak. Sözlük
veritabanında tutulduğu için buradan eklenen bir eşanlamlı aramayı anında
iyileştirir, sürüm çıkmaya gerek kalmaz.

### Link öneki

```
/<merchant-url>            Örn: /https://www.trendyol.com/...
```

Önek yalnızca bir **kısayoldur** (docs/decisions/0035): dış adres geri
kurulur ve kanonik link araması adresine yönlendirilir. Arama kutusuna
yapıştırılan link (`/?q=https://...` (eski `/ara?q=`) ya da ana sayfa kutusunun kodlu
`/https%3A%2F%2F...` biçimi) de aynı adrese gelir:

```
/sohbet/link?url=<kodlanmış kanonik adres>    izleme parametresiz, fragment'sız
```

Akış: adres doğrula (SSRF yazım denetimi) → kanonik değilse kanonik adrese
307 → katalogda eşleşmiş ürün varsa `/urun/<slug>` → önbellekte sonuç varsa
göster → yoksa kuyruğa al, "Ürün inceleniyor…" bekle → sonuç ya da açık bir
hata. Fiyatlı ürün sayfası `discovery_source = 'user_link'` ile kataloğa
kalıcı olarak yazılır; fiyatsız ürün sayfası yalnızca arama sinyalidir.

Bilinmeyen ürün akışı ilk günden çalışmalıdır. Paylaşılan linklerin önemli bir
kısmı katalogda olmayan ürüne gidecek.

**Öneri:** Bu özellik için kısa bir ikinci alan adı alın. Paylaşılabilirlik
uzunlukla ters orantılıdır.

## Teknik kurallar

- Slug'lar Türkçe karakter içermez: `ç→c`, `ğ→g`, `ı→i`, `ö→o`, `ş→s`, `ü→u`
- Slug değişirse `product_slug_history` üzerinden 301 yönlendirilir. Hiçbir URL ölmez.
- Ürün sayfalarında `Product` ve `Offer` yapılandırılmış verisi (schema.org)
- Sayfalama `?sayfa=2`, `rel=next/prev` ile
- `robots.txt`: `/git/`, `/panel/`, `/yonetim/`, `/gecmis`, `/hesap` indekslenmez
- Sitemap parçalı üretilir, dosya başına en fazla 50.000 URL
- `/trend/` ve `/firsatlar` ISR ile üretilir, istek anında hesaplanmaz
- `/trendler` ve `/trendler/<slug>` ürün kapısının arkasındadır (`requireProductAccess`);
  ürün kapalıyken robots/sitemap dışıdır, `/kesfet` ile aynı. Ürün bağlarını toplu iş
  (`services/ingest/curate`) yazar, sayfa yalnızca okur.
- **Trend sayfaları günlük değişmez.** Google sıralamaya almak için içeriğin
  bir süre kararlı kalmasını ister; her gün baştan yazılan sayfa hiç sıralanmaz.
  Günlük rotasyon yalnızca `/kesfet` ızgarasına özgüdür.

## Faz dağılımı

| Faz | Rotalar |
| --- | --- |
| MVP-0 | `/`, `/ara`, `/ara/gorsel`, `/urun/<slug>`, `/git/<clickId>`, kök catch-all, `/yonetim/eslestirme`, `/yonetim/sozluk` |
| MVP-1 | `/giris`, `/kaydettiklerim`, `/alarmlar`, `/gecmis`, `/hesap`, `/firsatlar` |
| MVP-2 | `/@handle`, `/panel/*`, `/kesfet` |
| Faz 4 | `/trend/<slug>` (dönemlik snapshot), `/kategori`, `/marka`, `/alternatif` |
| Sonradan | `/trendler`, `/trendler/<slug>` (karar 0077; ürün keşfi koleksiyonu) |

Yönetim ekranlarının MVP-0'da olması sürpriz gelebilir; sebebi eşleştirme
kuyruğunun ilk günden dolmaya başlaması. Onaysız kuyruk, kötü katalog demektir.
# Bakım ve sistem durumu

- `/durum`: bağımsız HTML sistem durumu ekranı; `next` güvenli yerel dönüş yoludur.
- `/api/system-status`: önbelleksiz public durum JSON'u; yönetici bilgisi içermez.
- `/yonetim/bakim`: admin rolüne özel mod, mesaj, tahmini bitiş ve hizmet yönetimi.

Kurulum, erişilebilirlik sınırları ve bağımsız Worker uçları: [maintenance.md](maintenance.md).

