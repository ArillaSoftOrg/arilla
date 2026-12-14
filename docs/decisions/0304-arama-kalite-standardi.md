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
4. **Etiketler yapay zekâ taslağıdır** (`ai_draft`). İnsan onayı olmadan "doğrulanmış" sayılmaz ve
   mutlak kalite iddiasında kullanılmaz; yalnız önce/sonra kıyası ve regresyon için kullanılır.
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

## Kapı

`qualityGate`: genel ortalama iyileşse de tek bir kategoride ciddi gerileme başarısızdır (tolerans:
`max(0.03, 0.3 / kategorideki sorgu sayısı)`); doğrulanmış hata sorgularında tolerans yoktur.
Canlı katalog değişimi kapıya girmez: girdi sürümlü `fixtures/frozen-catalog.json`, beklenen sonuç
`fixtures/gate-baseline.json`. Taban yalnız bilerek yenilenir (`SEARCH_GATE_WRITE=1`) ve fark PR'da
gerekçelendirilir; kapıyı geçirmek için taban yenilenmez.

Her doğrulanmış yeni arama hatası `regression: true` sorgusu olarak eklenir.

## Sınırlar

- Desen tabanlı yargı başlık dışındaki bilgiyi görmez.
- Dondurulmuş set aday kapsamını ölçmez (yalnız seçilmiş ürünler içinde sıralama ve uygunluk);
  kapsam canlı benchmark'ta ölçülür.
- Bağlam sızıntısı ve netleştirme retrieval setinde ölçülmez; `clarification/eval` ve gerçek
  sohbet kabulünde ölçülür.

## Reddedilen

Ayrı yeni değerlendirme sistemi; CI'dan üretim veritabanına sorgu; her PR'da ücretli model koşusu;
yapay zekâ etiketini insan onayı saymak.
