# 0226 — Arama zaman sınırları: doğruluk hızdan önce

**Tarih:** 29 Kasım 2026
**Durum:** Kabul edildi (kullanıcı kararı: "yavaş olması önemli değil, önemli olan doğru sonuç vermesi").
**İlişkili:** 0206 (adım bütçesi), 0214 (son çare adımı), 0216 (fiyatlı geri düşüş), 0190 (anlamsal sunum).

## Bağlam

29 Kasım'da üretimde salt okunur arama ölçümü (`search-probe`, 32 sorgu):

- `/sohbet?q=` metin araması 5 sn sınırında iptal edilip (57014) **boş** döndü: "kulaklık" (6,3 sn),
  "laptop çantası" (7,5 sn), "araç telefon tutucu" (7,5 sn), "uzaktan kumandalı araba" (4,4 sn).
- Sohbet katalog yolu 4 sn sınırında üç sorguda "intent search timed out" verdi.
- Anlamsal sunumun KNN sorgusu 400 ms sınırında neredeyse her sorguda zaman aşımına düştü; anlamsal
  aday hiç eklenmedi.
- Fallback bütçesi (toplam 1,5 sn, adım 1 sn) milyonluk katalogda yazım/takma ad adımlarını kesiyor.

Sınırlar hız için konmuştu; sonuç olarak kullanıcı var olan ürünler için "sonuç yok" görüyor.

## Karar

| Sabit | Eski | Yeni |
| --- | --- | --- |
| `TEXT_SEARCH_TIMEOUT_MS` | 5 sn | 15 sn |
| `PRICED_RETRY_TIMEOUT_MS` | 2 sn | 5 sn |
| `FALLBACK_TIME_BUDGET_MS` | 1,5 sn | 6 sn |
| `FALLBACK_STAGE_BUDGET_MS` | 1 sn | 4 sn |
| `INTENT_SEARCH_TIMEOUT_MS` (sohbet) | 4 sn | 15 sn |
| `SEMANTIC_SERVING_SQL_TIMEOUT_MS` | 400 ms | 2 sn |

Sınırlar kaldırılmaz: bağlantı havuzunun sonsuz tutulmaması ve hatalı sorgunun sistemi kilitlememesi
için üst sınır kalır. Model çağrısı sınırları (Gemini, embedding) değişmez.

## Kabul edilen risk

Yavaş sorgularda yanıt 15 sn'ye kadar uzayabilir ve eşzamanlı yükte bağlantılar daha uzun tutulur.
Yük artarsa önce sorgu planları iyileştirilir; sınır geri düşürülmez.

## Reddedilen

- **Sınırı tamamen kaldırmak:** tek bir patolojik sorgu bağlantı havuzunu kilitleyebilir.
- **Sınırları koruyup yalnız sorgu optimizasyonu:** doğru ama uzun iş; bu arada kullanıcı boş sonuç görür.
