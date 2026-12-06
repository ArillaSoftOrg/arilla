# 0255 — Canlı kur: exchangerate.dev (15 dk gecikmeli), TCMB yedek

**Tarih:** 6 Aralık 2026
**Durum:** Kabul edildi (kullanıcı onayı, 6 Aralık 2026). 0113'ün "ticari kur API'si değil" kararını
yalnızca **ücretsiz plan** için gevşetir. Bu dosyanın ilk sürümü `open.er-api.com` seçmişti; ölçümden
sonra sağlayıcı exchangerate.dev oldu. Migration 0136 (`open_er_api` kaynağı) birleşti ama KULLANILMAYACAK.

## Bağlam

- Yurt dışı (AliExpress, USD) fiyatı TL'ye TCMB bülteniyle çevriliyordu (0113, 0124): günde bir, iş günü.
- İstek: tarayıcıda "USD kaç?" yazınca görülen güncel kurla fiyat.
- Ölçüm (6 Aralık 2026, Pazar): exchangerate.dev USD/TRY 50,957 (4 Aralık 21:59:59 UTC Cuma kapanışı,
  `market_session=weekend`), open.er-api 50,969, AİB 50,997, TCMB satış 50,8999. Hepsi %0,2 içinde.
  Son 22 iş gününde TCMB satış / AİB ortalama sapma %0,04 (en çok %0,19).
- Saniyelik kur ücretsiz yok; ücretsiz plan 15 dakika gecikmeli. Hafta sonu piyasa kapalıdır: kur Cuma
  kapanışıdır, "yeni" değildir.

## Karar

1. **Sağlayıcı:** `https://api.exchangerate.dev/v1/latest/{base}?symbols=…`, `Authorization: Bearer`
   (`EXCHANGERATE_DEV_API_KEY`, yalnızca sunucuda). Yalnızca gereken semboller istenir: tek geçersiz
   sembol tüm isteği 400 ile düşürür.
2. **Saklama:** yeni tablo `fx_rate_live` (migration 0137), APPEND-ONLY. Tekillik sağlayıcının
   `effective_at` zamanı; piyasa kapalıyken aynı değer yeniden yazılmaz. `fx_rate` (TCMB) değişmez.
3. **Kabul kuralları (Python işçisi):** `result=success`; `stale=false`; oran sonlu ve > 0;
   `effective_at` gelecekte değil ve çok eski değil; son kabul edilen canlı orandan ya da TCMB'den
   %3'ten fazla sapan değer REDDEDİLİR (satır yazılmaz, alarm). Reddedilen veri geçerli kuru ezmez.
4. **Seçim kuralı (core):** geçerli (bayat olmayan, TCMB ile uyumlu) en yeni canlı kur; yoksa TCMB
   (en çok 4 gün). Canlı kur yokken davranış bugünküyle aynıdır.
5. **Gösterim:** fiyatın yanında sürekli "≈" zorunlu değil. Açıklamada kalır: dönüştürülmüş tutar kesin
   mağaza satış fiyatı değildir, kur kaynağı ve kur zamanı, kargo ve vergi dahil değildir.
   Ücretsiz plan şartı: kuru gösteren her ekranda görünür "Rates by Exchangerate.dev" bağlantısı
   (https://exchangerate.dev).
6. **Yeniden dağıtım yasak:** ham ya da türev kur verisi kendi API/MCP/veri akışımızdan geçmez. `apps/mcp`
   ve Data API'ye çevrilmiş yurt dışı fiyat konmaz.
7. **Kota ve sıklık (kullanıcı kararı, 6 Aralık 2026): 30 dakikada bir.** Günde 48 çağrı, ayda ≈ 1.490;
   piyasa kapalıyken (Cuma 22:30 – Pazar 21:45 UTC) çağrı atlanırsa ≈ 1.070 (limit 5.000, 10/dk).
   Veri zaten 15 dakika gecikmeli; 30 dakikalık çekim kur yaşını en çok ~45 dakikaya çıkarır.
8. **Devreye alma:** önce shadow (satır yazılır, arama kullanmaz; en az 1-2 iş günü; canlı/TCMB farkı,
   gecikme, reddedilen satır), sonra `on`. Timer değişikliği ve mod geçişi ayrı onay ister.

## Reddedilen alternatifler

| Alternatif | Neden değil |
| --- | --- |
| open.er-api.com | Günde bir güncelleme, para birimi başına zaman damgası ve bayat işareti yok |
| Frankfurter (AİB) | Yalnızca iş günü, günlük; TCMB'den taze değil |
| Google kur kutusunu okumak | Açık API yok; kazıma şartlara aykırı ve kırılgan |
| İstek anında dış kur çağrısı | İstek yolunda dış bağımlılık; kuru toplu iş yazar, istek yolu okur |
| `fx_rate`'e `observed_at` eklemek | `fx_rate_uniq` günlük ve eski kod `ON CONFLICT` ile ona dayanır; geriye uyumsuz |
| TCMB'yi kaldırmak | Resmî kaynak; yedek ve doğrulama çapası olarak kalır |

## Sonraki adımlar

PR B: `services/ingest` `fx-live` komutu (shadow). PR C: `packages/core` seçim kuralı ve kart metni
(`docs/copy.md`, `ForeignPrice` zaman bilgisi).
