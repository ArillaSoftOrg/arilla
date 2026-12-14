# Değerlendirme altyapısı (Faz 1A-1)

Amaç: arama, niyet, eşleştirme ve görsel benzerlik kalitesini **ücretli API
çağırmadan**, deterministik ve tekrarlanabilir ölçmek. Üretim eşikleri ve
ağırlıkları bu çalışmayla değişmez; yalnızca mevcut değerler ölçülür.

## Komutlar

| Alan | Komut | Gereksinim |
|---|---|---|
| Metrik birim testleri | `pnpm --filter @arilla/core test` (`src/eval/*`) | yok |
| Niyet | `pnpm --filter @arilla/core eval:intent [-- --json out.json]` | yok |
| Eşleştirme | `cd services/ingest && python -m resolve.eval_offline` | yok |
| Eşleştirme temel çizgi yenile | `... --write-baseline tests/fixtures/matching/baseline.json` | bilinçli karar |
| Görsel benzerlik | `python -m resolve.image_eval --dataset image_pairs.json` | önceden üretilmiş vektörler |
| Arama (canlı) | `node scripts/search-eval.ts --json run.json` | yerel DB + bootstrap katalog |
| Arama karşılaştırma | `pnpm --filter @arilla/core eval:search-compare -- temel.json yeni.json` | yok (iki JSON) |
| Arama benchmark'ı (taslak set) | `pnpm --filter @arilla/core bench:search` | DB (üretimde salt okunur, `docs/ops.md`) |
| Benchmark karşılaştırma | `BENCH_COMPARE=temel.json,yeni.json pnpm --filter @arilla/core bench:search` | yok (iki JSON) |

Regresyon varsa karşılaştırma komutları çıkış kodu 1 döner.

## Metrikler

- Precision / Recall / F1, macro-F1: `packages/core/src/eval/metrics.ts`, `services/ingest/resolve/eval_metrics.py`
- Precision@5, NDCG@10, sıfır sonuç oranı: `packages/core/src/eval/search-eval.ts`
- Yanlış ürün eşleştirme oranı (FP / (FP+TN)): kuyruk ve otomatik kabul için ayrı
- Regresyon karşılaştırması: `compareRuns` (TS), `compare` (Python); metrik başına iyi yön, tolerans

## Veri setleri ve etiket sayıları (yalnızca doğrulanmış)

| Set | Doğrulanmış | Hedef | Dosya |
|---|---|---|---|
| Eşleştirme (metin, DB'siz) | 73 çift (32 aynı / 41 farklı) | 300 | `services/ingest/tests/fixtures/matching/pairs.json` |
| Eşleştirme (çapraz mağaza, DB'li) | 48 çift (33 / 15) | | `.../overlap_pairs.json` |
| Arama | 38 sorgu (8 "katalogda yok") | 150 | `packages/core/src/search/eval/bootstrap-queries.json` |
| Niyet | 25 vaka | 200–300 | `packages/core/src/eval/datasets/intent-golden.json` |
| Görsel benzerlik | 0 (ölçüm kodu hazır) | | `resolve/image_eval.py` biçimi |

Hedeflere ulaşılmadı; sayılar sahte etiketle doldurulmadı.

## Kurallar

- Bir örnek yalnızca insan doğrulamasıyla (`label_source: human` ya da kanıtı
  belgelenmiş) altın sete girer. Doğrulanmamışlar `candidates/` altında
  **etiketsiz** tutulur ve ölçüme girmez.
- Tekrar ve aşırı benzerlik `dataset-lint.ts` ile denetlenir (Jaccard ≥ 0.9).
- Test fixture'larına kişisel veri, gerçek kullanıcı sorgusu ya da ham görsel
  konmaz (kural 10, `docs/kvkk.md`); görsel için yalnızca vektör + etiket.
- Testler Gemini/Jina çağırmaz; `interpreter.test.ts` sahte sağlayıcı kullanır.

## Arama benchmark'ı (arama geliştirme planı F-1, TASLAK)

Gerçek katalogda (üretimde salt okunur) arama hattını sınıf sınıf ölçer. Kod:
`packages/core/src/search/eval/benchmark/` (`judge.ts`, `report.ts`, `queries.ts`),
koşucu `packages/core/scripts/search-benchmark.ts`.

- **Güncel standart:** karar 0304 (500+ sorgu, 17 kategori, derecelendirilmiş niyet, `regression`
  ve `validation` bölümleri, kategori kapısı, ürün düzeyinde etiketli katalog ve manifest).
  Aşağısı ilk seti anlatır.
- **İlk set:** ~180 sorgu, 11 sınıf: kısa, uzun doğal dil, belirsiz, çok dilli, marka/model,
  aksesuar isteyen, fiyat filtreli, öznitelik, kullanım amacı, yazım hatası, kontrol.
  Holdout kimlikten kararlı ayrılır (~%20, `splitOf`). Ayar yalnızca `dev` bölümünde yapılır.
- **Yargı:** sorgu başına desenler. `type` ürün türüdür. `rel` niteleyicilerdir. `leak` aksesuar
  ve parça başlığıdır. Kademeler: 2 = ilgili, 1 = tür doğru ama niteleyici eksik, 0 = yanlış ya da sızıntı.
  Yargı dönen başlıkta yapılır; katalogu tarayan ek sorgu yoktur.
- **Metrikler:** P@5, P@10, nDCG@10, MRR, Recall@10/@50, ürün türü doğruluğu@10,
  sızıntı@10, sıfır sonuç, zaman aşımı, p50/p95/p99 gecikme.
  Gecikme tur bazında ayrılır: tur 1 soğuk, sonrakiler sıcak.
- **Recall havuzlanır (TREC pooling):** bilinen ilgili küme, karşılaştırılan koşuların
  birleşimidir. Recall mutlak değildir, o koşulara görecelidir.
- **Durum:** desenler yapay zekâ taslağıdır, **insan onayı yok**. Bu yüzden "doğrulanmış set"
  tablosuna girmez. Sayılar taban çizgisi ve göreli kıyas (önce/sonra, ablasyon) içindir;
  mutlak kalite iddiası için kullanılmaz. Onaylanan sorgular ayrı bir sürümle işaretlenir.
- **Ölçmediği:** IntentV2 (Gemini) yorumu ve yazım normalizasyonu. Ana sayfa yolunda anlamsal
  sunum da ölçülmez (sohbet yolunda üretimdeki gibi çalışır). Eşzamanlı yük de ölçülmez.
- **Filtre doğruluğu@10 (F0a):** yalnız açık fiyat kısıtlı sorgularda (`priceMaxTl` / `priceMinTl`,
  "2000 tl altı" gibi rakamlı ifade). İlk 10 kartta gösterilen fiyatın aralıkta olma oranıdır;
  fiyatsız kart doğrulanamaz ve başarısız sayılır. "ucuz", "uygun fiyatlı" kısıt değildir, ölçülmez.
  Kısıtlı sorgu yoksa değer yoktur ve karşılaştırmaya girmez.
- **Aşama kırılımı (F0a):** `BENCH_STAGES=1` her çalışmayı arama izinde (`src/search/stage-trace.ts`)
  koşar: bağlantı bekleme + BEGIN, slot arama, ana ifade, başlangıç fiyatı, `search()` çağrı sayısı
  (fallback adımları dahil), aday sınırı dolu mu, denenen adımlar. İz yokken (üretim istek yolu)
  kayıt fonksiyonları hiçbir şey yazmaz; arama davranışı değişmez.
  `BENCH_EXPLAIN=1` ana ifadeyi aynı işlemde `EXPLAIN (ANALYZE, BUFFERS)` ile bir kez daha koşar ve
  aday toplama (`CTE cand`) ile kalan (teklif seçimi, kapı, skor, görsel tekilliği, sıralama) payını
  verir. `best_offer` tek tüketicili olduğu için planlayıcı onu satır içine alır; süresi "kalan"
  içindedir. EXPLAIN satırın `ms`'sini şişirir: gecikme tabanı EXPLAIN'siz ayrı koşudan okunur.

## Kapsam dışı (sonraki adımlar)

Faz 1A-2 (sonuç tabloları/migration), CI'a Python eval adımı (CI Python işi
ayrı PR'larda yürüyor), canlı Gemini niyet doğruluğu, gerçek Jina vektörleriyle
görsel set.

## Kalıcı kayıt (Faz 1A-2, karar 0096)

Koşu sonuçları `dataset_snapshot` / `ai_eval_run` / `ai_eval_case`, model çağrısı
hataları `ai_error_event` tablolarına `packages/core/src/eval/store.ts` ile yazılır.
Ham sorgu/metin/görsel/kullanıcı kimliği yazılmaz; vaka anahtarı fixture metninin
hash önekidir. Üretim çağıranlarına bağlama ve cron temizliği ayrı iştir.

## Yönetim paneli (Faz 1A-3, karar 0097)

`/yonetim/ai/kalite` kayıtlı koşuları okur; model çağırmaz. Anahtar sözleşmesi
`packages/core/src/eval/metric-keys.ts`. Koşular `--record` ile yazılır
(aşağıda); kayıt yoksa panel "Henüz veri yok" gösterir.

## Kayıt (Faz 1A-4, karar 0098)

```
pnpm --filter @arilla/core eval:intent -- --record
pnpm --filter @arilla/core eval:search -- --record
python -m resolve.eval_offline --json > out.json
pnpm --filter @arilla/core eval:record-matching -- out.json --record
```

`--record` yoksa yazılmaz. `--record` için izole test veritabanı gerekir:
`EVAL_RECORD_DB_NAME=<adres sonundaki ad>` verilmeli ve ad `test`/`eval`/`scratch`/`sandbox`
parçası taşımalı (örn. `arilla_eval_test`); aksi halde reddedilir. Aynı koşu tekrar yazılmaz. Görsel benzerlik
için etiketli veri olmadığından kayıt yolu yoktur.

## Gemini hata kaydı (karar 0099)

Sohbet ve sorgu yorumu hataları `ai_error_event`e yazılır (sonuç başına tek olay, sınırlı süreli, asla fırlatmaz).
