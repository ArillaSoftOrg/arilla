# 0304 — Arama kalite standardı: katalog geneli benchmark, derecelendirilmiş niyet, regresyon kapısı

Tarih: 2026-12-14

## Sorun

Sorgular tek tek düzeltildi; bir düzeltme başka kategoriyi bozdu, çözülen hatalar geri geldi.
Ölçüm elektronik ağırlıklıydı ve "doğru tür" tek başarı ölçütüydü: "telefon" sorgusunda 30 telefonun
30'u da tuşlu olabilir.

## Karar

Mevcut benchmark (`packages/core/src/search/eval/benchmark/`, karar 0235 çizgisi) genişletilir;
ikinci bir değerlendirme sistemi kurulmaz.

1. **Set:** en az 500 sorgu, 16 ürün kategorisi + kontrol, 20 sorgu türü. Elektronik %40'ı geçmez.
2. **Bölümler:** `dev` (ayar), `validation` (seçim), `holdout` (yalnız son kontrol), `regression`
   (doğrulanmış eski hatalar). Test sorgusuna özel kod yazılmaz.
3. **Derecelendirilmiş uygunluk:** birincil · güçlü alternatif · ikincil niyet · zayıf/belirsiz ·
   ilgisiz. İkincil alt tür (tuşlu telefon, endüstriyel bilgisayar, çalı süpürgesi) kataloğdan
   dışlanmaz; kullanıcı açıkça isterse birincildir.
4. **Doğruluk kaynağı ürün düzeyinde etikettir** (`labels.ts`): tür, ana ürün / aksesuar / parça /
   belirsiz, alt tür, uyumluluk. Sorgu beklentisi (birincil ve ikincil niyet, zorunlu şart) bu
   alanlardan puanlanır. Başlık desenleri yalnız 500+'lık canlı sette tarama ölçüsüdür.
   Etiketler yapay zekâ taslağıdır (`ai_preliminary`, çok dilli kümeyle aynı kural); insan onayı
   (`scripts/search-labels.ts export|import`, `type` + `kind` + `annotator`) olmadan doğrulanmış
   sayılmaz. 500+ sorgunun tamamını etiketlemek gerekmez: katmanlı etiketleme kümesi ayrıdır.
5. **Ölçüler:** P@5/10/30, Recall@K (havuzlanmış; katalogdaki bütün uygun ürünler bilinmez), nDCG,
   derecelendirilmiş nDCG, MRR, ürün türü doğruluğu, birincil ve ikincil niyet oranı, aksesuar
   sızıntısı, şart ihlali, mükerrer, sıfır sonuç, zaman aşımı, p50/p95/p99; kategori, tür, mağaza ve
   ürün dili kırılımında.

## Katmanlar

| Katman | Nerede | Ne zaman | Model |
|---|---|---|---|
| Kural, yargı ve kapı birim testleri | `pnpm -r test` | her PR (zorunlu) | yok |
| Dondurulmuş katalog kapısı | `search-gate.integration.test.ts` (CI `integration`) | her PR (zorunlu) | yok |
| Canlı katalog benchmark'ı | `bench:search`, salt okunur (`docs/ops.md`) | arama davranışını değiştiren dağıtımdan önce ve sonra | yok |
| Gerçek sohbet kabulü | `/?s=<id>`, gerçek Gemini, Playwright | arama/sohbet davranışı değiştiğinde | gerçek |

## Etiketli katalog

`fixtures/labeled-catalog.json` aramadan **bağımsız** seçilir: üretimde salt okunur, sınırlı
(`statement_timeout`, aile başına birkaç satır) katalog sorguları (`fixtures/discovery-spec.tsv`).
Aramanın hiç bulmadığı doğru ürün de kümededir; bilinen ilgili küme etiketten gelir. Doğru ana ürün,
doğru ve yanlış aksesuar, yedek parça, ikincil alt tür, benzer başlıklı ilgisiz, Türkçe / İngilizce ve
belirsiz ürün birlikte bulunur.

## Kapı

`qualityGate` kategori VE sorgu türü bazında çalışır; metrikler P@10, tür doğruluğu, sızıntı,
birincil / ikincil niyet, şart ihlali, sıfır sonuç, zaman aşımı, sabit havuzlu Recall@10.

- **Dondurulmuş (CI, zorunlu):** girdi belirlenimcidir (iki ardışık koşu birebir aynı); tolerans
  yarım karttır (`0.05 / sorgu sayısı`). Açık fiyat şartı ihlali tabandan bağımsız olarak sıfırdır.
  Regresyon sorguları toleranssız. Negatif test aksesuar koruması kapatılınca kapının düştüğünü
  kanıtlar.
- **Canlı:** `max(0.03, 0.3 / n)` (genel 0.01) ve ayrıca aynı girdiyle iki koşunun ölçülen farkı
  (`BENCH_NOISE=a.json,b.json`); p95 %25 + 500 ms kötüleşirse başarısız. 14 Aralık A/A ölçümünde bir
  kategori (n=12) kendiliğinden 6,7 puan oynadı; canlı katalog ve anlamsal hat belirlenimci değildir.

Taban yalnız bilerek yenilenir (`SEARCH_GATE_WRITE=1`) ve fark PR'da gerekçelendirilir. Her
doğrulanmış yeni arama hatası `regression` sorgusu olarak eklenir.

Her koşu manifest taşır (`manifest.ts`): git commit, fikstür ve sorgu özeti, sözlük özeti, etkin
kural sürümü, anlamsal indeks, arama ayarları ve bayraklar.

## Sınırlar

- Dondurulmuş kümede marka, kategori, yurt dışı kökeni, fiyat geçmişi ve vektör yoktur; anlamsal
  hat ve milyonluk katalogdaki aday penceresi canlı benchmark'ta ölçülür.
- `searchByIntent` sohbet benchmark'ı değildir: model, netleştirme ve geçmiş ölçülmez. Bunlar sohbet
  regresyon testlerinde ve gerçek sohbet kabulünde (`/?s=`) ölçülür.

## Reddedilen

Ayrı yeni değerlendirme sistemi; CI'dan üretim veritabanına sorgu; her PR'da ücretli model koşusu;
yapay zekâ etiketini insan onayı saymak.

Ek (14 Aralık): CI kapısı kendi boş veritabanını kurar (migration'lar + etiketli katalog). Paylaşılan
test veritabanında koşarken başka dosyaların bıraktığı ürünler sonucu değiştiriyordu.
