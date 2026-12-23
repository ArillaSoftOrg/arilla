# 0235 — Metin araması aday toplama: üretim ölçümü ve seçenekler (uygulanmadı)

**Tarih:** 2 Aralık 2026 · **Durum:** ölçüm + öneri; arama kodu DEĞİŞMEDİ · **İlgili:** 0129 (aday
sınırı), 0206/0226 (zaman sınırları), 0208 (aday sınırı ölçümü), 0215 (dağıtılmış dallar), #418 (aday PK
birleştirmesi), F0a ölçüm altyapısı (#432)

## Ölçüm (üretim, salt okunur, #418 sonrası)

`search-benchmark` (`BENCH_STAGES=1`, 178 sorgu × 2 tur, tek bağlantı, 1c25da7e):

| Yol | p50 | p95 | p99 | zaman aşımı |
|---|---|---|---|---|
| ana sayfa | 1,93 sn | 10,1 sn | 15,4 sn | %0 |
| sohbet | 1,28 sn | 8,9 sn | 15,1 sn | %1,1 |

- Süre ana ifadede. Slot arama p50 56 / p95 234 ms; bağlantı ~0; başlangıç fiyatı ~2 ms.
- Aday sınırı dolan sorgular %83. Bunlarda ana ifade p50 2,0 sn, p95 9,3 sn. Fallback'e inen %14.

`BENCH_EXPLAIN=1` (ana sayfa, 178 sorgu, `EXPLAIN (ANALYZE, BUFFERS)` aynı salt okunur işlemde):

- Aday toplama (`CTE cand`): p50 580 ms, p95 4,4 sn, p99 6,1 sn. **Sürenin %87'si.**
- Kalan (teklif + kapı + skor + tekillik + sıralama): p50 152 ms, p95 435 ms. Aday başına 0,19 ms
  (p95 0,43). 0208'in "aday başına 0,5–2 ms" tahmini skorlama için geçerli değil; maliyet adayı BULMAKTA.
- En yavaşlar yaygın baş isimler: "wireless earbuds" (298 aday, 6,5 sn), "running shoes", "araç
  telefon tutucu", "kamp lambası", "çanta", "kulaklık".

İndeks istatistiği (`pg_stat_user_indexes`, salt okunur):

- `product` canlı satır sayısı 24,4 milyon.
- `product_title_fold_foreign_trgm` 5,6 GB; 27,5 bin taramada 1,79 milyar indeks girdisi okumuş,
  yani tarama başına ~65 bin.
- `gin_pending_list_limit` 4 MB, autovacuum güncel. Bekleme listesi kök neden değil.

**Kök neden.** Aday dalları katlanmış başlıkta kelime başı regex'iyle trigram GIN kullanıyor.
GIN yalnızca bitmap taraması yapar: yaygın bir terimde bitmap tüm eşleşmelerle kurulur, heap'te regex
yeniden denetlenir. Az adayla biten iki terimli sorguda ("wireless earbuds") `LIMIT`'e erken
ulaşılamadığından bütün kesişim denetlenir.

## Denenen ve reddedilen (yerel, 1 milyon ürün, aynı benchmark)

**Kelime düzeyi tam metin (`to_tsvector('simple', katlanmış başlık)` ifade GIN'i + önek tsquery,
`SEARCH_CANDIDATE_MODE=tsv`).**

| | regex | tsv |
|---|---|---|
| p50 / p95 / p99 | 214 / 1.081 / 2.178 ms | 226 / 2.881 / 9.401 ms |
| nDCG@10 | 0,760 | 0,755 |
| R@10 | — | −0,8 puan |
| zaman aşımı | %0 | %0,6 |

Kısa önekler (`kula:*`) çok sayıda kelimeyi tarıyor; `<->` ifade sorgusu konum için yine heap okuyor.
Bu yaklaşım **reddedildi**. Prototip `feature/search-candidate-tsv` dalında, birleştirilmedi.

**Kullanılmayan GIN'i kaldırıp önbelleği rahatlatmak (`product_title_trgm`).** Reddedildi:
`resolve/candidates.py` kullanıyor (0169, 0185 bu yüzden tuttu).

## Seçenekler (karar bekliyor)

1. **Baş isim aday havuzu (toplu iş).** Sık baş isimler için önceden hesaplanmış, alaka ve kalite
   sıralı aday kümesi (örn. terim başına 5 bin ürün kimliği). İstek yolu yalnız okur (kural 2).
   - Yaygın terimde bitmap yok.
   - Bedeli: tazelik (gece), depolama, sözlük kapsamı.
   - 0208'in "en ucuz garantisi" sorununu da çözer (havuz fiyatla da sıralanabilir).
2. **Anlamsal aday ağırlığı.** BGE-M3 KNN (0190, prod'da açık) geniş baş isimlerde aday kaynağı
   olur; trigram dalı yalnız seçici sorgularda koşar. Doğruluk etiketli setle ölçülmeli.
3. **Arama motoru (OpenSearch).** Kodda "asıl çözüm arama motorudur" notu var. Ayrı servis; mimari
   kural "mikroservis yok" ile tartılmalı.
4. **Kısa vadeli:** yaygın baş isimde aday sınırını düşürmek. Doğruluk riski var (0205/0208); yalnız
   etiketli ölçümle.

Öneri: önce (1). Kural 2 ile uyumlu, yeni servis gerektirmiyor ve 0208 ile birleşiyor. Uygulama ayrı
karar + migration + toplu iş + bayraklı istek yolu; kabul ölçütü bu sayfadaki benchmark'ın p95'i ve
kalite karşılaştırmasıdır (gerileme yok, tolerans ±1 puan).
