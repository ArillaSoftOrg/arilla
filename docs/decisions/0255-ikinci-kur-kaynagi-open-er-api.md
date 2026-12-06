# 0255 — İkinci kur kaynağı: open.er-api.com, hafta sonu dahil günlük kur

**Tarih:** 6 Aralık 2026
**Durum:** Kabul edildi (kullanıcı onayı, 6 Aralık 2026). 0113'ün "ticari kur API'si değil" kararını
yalnızca **ücretsiz, anahtarsız** bir ikinci kaynak için gevşetir; TCMB birincil ve resmî kaynak kalır.

## Bağlam

- Yurt dışı (AliExpress, USD) fiyatı TL'ye TCMB bülteniyle çevrilir (0113, 0124). TCMB hafta sonu ve
  tatilde bülten yayımlamaz; bugün (Pazar) en güncel kur 4 Aralık'tır.
- Kullanıcı isteği: tarayıcıda "USD kaç?" yazınca görülen güncel kurla fiyat göstermek.
- Ölçüm (6 Aralık 2026, herkese açık uçlar): ücretsiz kaynakların **hiçbiri saniyelik değil**.
  `open.er-api.com` günde bir kez (00:02 UTC, hafta sonu dahil), Frankfurter (AİB) yalnızca iş günü,
  `fawazahmed0` günde bir kez güncellenir. Saniyelik kur ücretli sağlayıcı ister.

## Karar

1. `fx_rate.source` değerleri: `tcmb`, `open_er_api` (migration 0136, yalnızca CHECK genişlemesi).
2. `open_er_api`: `https://open.er-api.com/v6/latest/USD` (anahtarsız). Orta piyasa kuru, `rate_kind =
   'forex_selling'` olarak yazılır ki tüketiciler tek türü okusun; kaynak kolonu ayrımı korur.
   `effective_date` = kaynağın `time_last_update_utc` tarihi.
3. Seçim kuralı (sonraki PR'larda): en yeni `effective_date`; eşitse `open_er_api`. 4 günlük tazelik sınırı
   ve "kur uydurulmaz" kuralı aynen kalır.
4. Kaynak şartı: ücretsiz uç, kaynağa atıf ister ("Rates By Exchange Rate API"). Atıf kur kaynağı
   notunda gösterilir.

## Reddedilen alternatifler

| Alternatif | Neden değil |
| --- | --- |
| Google kur kutusunu okumak | Açık API yok; kazıma şartlara aykırı ve kırılgan |
| İstek anında dış kur çağrısı | İstek yolunda dış bağımlılık; kuru toplu iş yazar, istek yolu okur |
| Ücretli saniyelik API | Anahtar ve maliyet; bugün gerek yok |
| TCMB'yi kaldırmak | Resmî kaynak; yedek ve tutarlılık için kalır |

## Sonraki adımlar

PR 2: `services/ingest` ikinci sağlayıcı. PR 3: `packages/core` seçim kuralı ve kart metni
(`docs/copy.md`, "yaklaşık" etiketi).
