# 0256 — Sohbet paylaşım bağlantısı

## Karar

Kullanıcı, sohbetini başlıktaki **Paylaş** düğmesiyle salt okunur, herkese açık bir bağlantıya
çevirebilir (`/paylas/sohbet/<anahtar>`). Özellik `CHAT_SHARE_ENABLED=true` bayrağıyla açılır
(varsayılan kapalı; `CHAT_DISCOVERY_ENABLED` de açık olmalı). Bayrak kapalıyken düğme görünmez,
oluşturma reddedilir, bağlantı 404 verir.

- **Anahtar yetkidir** (capability URL): 16 rastgele bayt, base64url (22 karakter). Tahmin edilemez;
  sahibe bağlantıyı yeniden gösterebilmek için düz saklanır, yalnız sunucuda okunur.
- **Geri alınabilir:** `Paylaşımı kapat` anahtarı iptal eder (`revoked_at`), bağlantı anında 404 olur.
  Yeniden paylaşım yeni anahtar üretir. Bir sohbet için aynı anda tek aktif bağlantı vardır.
- **Aynı ömür:** sohbet silinince (90 gün saklama) ya da hesap silinince bağlantı CASCADE ile gider.
- **Arındırılmış görünüm:** görsel eki ve özeti, oylar/yorumlar, link mesajı yükü ve açık
  netlendirme sorusu paylaşılmaz (CLAUDE.md değişmez kural 10; `docs/kvkk.md`). Kullanıcı mesajları
  ve asistan metni görünür; arayüz bunu paylaşırken söyler.
- **Sonuçlar canlı yeniden sorgulanır** (`searchByIntent`): mesajlara kopyalanmaz, fiyat güncel kalır.
  Herkese açık sayfa **hiçbir model çağrısı tetiklemez** ve internet araması/oy/ürün araçları
  göstermez (CLAUDE.md değişmez kural 1). En yeni iki arama bloğu sonuçlarıyla, öncekiler yalnız
  anlaşılan ölçütlerle gösterilir.
- **İndekslenmez:** `noindex, nofollow, nocache`, `referrer: no-referrer`, `robots.txt` `/paylas/`,
  sitemap'te yok, `dynamic = force-dynamic` (iptal anlık). Ölçüm yolu genel şablona iner
  (`OTHER_PATH`); anahtar GA4/Umami'ye gitmez. Analitik olayı tanımlı değildir.
- **Kötüye kullanım tavanı:** kullanıcı başına 24 saatte 20 yeni bağlantı (`SHARE_CREATES_PER_DAY`).

## Gerekçe

Referans ürünlerde (paylaşılabilir sohbet bağlantısı) paylaşım büyüme kanalıdır; hesap gerektiren
özel sohbetin üstüne en küçük, geri alınabilir ve veriyi azaltan katman eklenir. Ayrı tablo,
append-only `chat_message`'a dokunmaz.

## Reddedilen

- **Dondurulmuş kopya** (paylaşım anındaki ürün/fiyat listesi): ek depolama ve ayrı saklama kuralı;
  fiyat bayatlar. Canlı sorgu zaten katalog verisidir ve her sorguda güncel.
- **`conversation` üstüne kolon:** `conversation` sık güncellenir; paylaşım ömrü ve iptal ayrı bir
  kayıttır.
- **Salt hash saklamak:** sahibe bağlantıyı yeniden gösterme ihtiyacını karşılamaz.
- **Paylaşılan sayfada `ChatResults` yeniden kullanımı:** ücretli internet araması ve oturum gerektiren
  araçları herkese açık bir sayfada tetiklerdi.

## Etkinleştirme koşulu

Üretimde açılmadan önce `/gizlilik` ve `/kvkk-aydinlatma` metninde paylaşım cümlesi ve hukuk onayı
(`docs/kvkk.md` "Sohbet paylaşım bağlantısı"). Bu karar bayrağı açmaz.

Migration: `0138_conversation_share.sql` (yalnızca ekleme, geriye uyumlu).
