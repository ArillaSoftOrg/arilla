# Arama benchmark raporu — 14 Aralık 2026

Kod yolları `packages/core/` altındadır. Koşu dosyaları: `v2-base.json`, `v2-elig.json` (506 sorgu, yalnız `chat` yolu, 1 tur, 11:44 ve 12:19 UTC'de bitti).

## Ana sonuç

- `SEARCH_ELIGIBILITY_V2=on` 506 sorgunun hiçbirinde **tek bir kart bile elemedi**. 61 sorguda fark yalnız anlamsal hattın eklediği kartlardır.
- Bu yüzden A/B fiilen A/A koşusudur ve ölçüm gürültüsünü gösterir. Bayrak açılmayacak.

| Metrik (tümü) | Kapalı | Açık |
|---|---|---|
| P@10 | 64,7 | 64,9 |
| Ürün türü doğruluğu | 74,2 | 74,3 |
| Aksesuar sızıntısı | 6,9 | 6,9 |
| Birincil niyet | 67,8 | 68,0 |
| İkincil niyet | 1,1 | 1,1 |
| Zaman aşımı (45 sn) | 4 sorgu | aynı 4 sorgu |
| p50 / p95 (ms) | 2497 / 11565 | 2306 / 10784 |

Zaman aşımı: `iphone 15 serisi` (iki kimlik), `orta sehpa`, `elektrikli scooter`. İlk 10'da sızıntı olan sorgu: 126 / 506.

En zayıf kategoriler (P@10): hırdavat 35,8, otomotiv 40,5, evcil hayvan 46,9, mobilya 48,3, kozmetik 50,8. 178 sorguluk eski sette P@10 77,1 idi; set farklı olduğu için bu bir gerileme değildir.

## 1. Etiketler nasıl oluşturuldu?

- **Ürün düzeyinde etiket yok.** Her sorguda düzenli ifadeler var: `type`, `rel`, `leak`, `secondary`, `exclude`, fiyat sınırı. Dönen kartın başlığı ve markası koşu anında yargılanır (`eval/benchmark/judge.ts:175`).
- Beklenen tür bir katalog taksonomisi kimliği değil, başlık desenidir.
- 328 sorgu `queries-catalog.ts` içindeki grup tanımlarından gelir, 178'i eski settir. Eski sette kategori, kimlikten tahmin edilir; eşleşmeyen `elektronik` sayılır (`queries.ts:645-664`).
- Kapsam: `type` 501, `rel` 273, `leak` 284, `secondary` 162, `alternative` **0**, `exclude` 8, fiyat 19, katalogda yok 5, regresyon 9.
- Bölümler: dev 295, validation 102, holdout 100, regresyon 9 (`judge.ts:124`).
- Desenleri yapay zeka yazdı. İnsan onayı yok; kayıtta ayrı bir `label_source` alanı da yok, yalnız set adı `-draft`.

## 2. Akıllı telefon ve tuşlu telefon farklı puan alıyor mu?

**Benchmark'ta kısmen, üretim sıralamasında hayır.**

- Kazançlar: birincil 4, güçlü alternatif 3, ikincil 2, zayıf 1, ilgisiz 0 (`judge.ts:67`). gNDCG ideali 10 birincil karttır (`report.ts:161`).
- Telefon grubunda `secondary` = tuşlu, yaşlı, telsiz. Örnek `15000 tl altı telefon`: ilk 10'da 1 birincil, 5 ikincil, 4 ilgisiz.
- **Bulunan etiket hatası:** "Tuşlu Telefon" başlığı (`cep` sözcüğü yoksa) `type` desenine uymuyor ve ikincil yerine ilgisiz sayılıyor.
- Eski setteki `telefon` ve `televizyon` sorgularında `secondary` deseni yok.
- `alternative` hiç kullanılmadığı için "güçlü alternatif" derecesi ölçülmüyor.
- Televizyon: ikincil = tüplü, CRT, karavan, 12 V. Diğer kategorilerde yalnız grubunda `secondary` yazılmışsa ayrım var.
- Üretim sıralaması `accessory_rank, score` şeklindedir (`search-sql.ts:641`). Alt tür sinyali yoktur. Baskın niyet sıralaması **henüz uygulanmadı**.

## 3. Hangi hat ölçülüyor?

- Doğrudan core fonksiyonu: `searchByIntent(db, emptyIntent(q))` (`scripts/search-benchmark.ts:189`).
- İçinde olanlar: yazım normalizasyonu, kural seti, aksesuar koruması, metin araması, anlamsal ekler (BGE-M3), mükerrer eleme. IntentV2 yalnız önceden saklanmış yorum varsa uygulanır.
- İçinde **olmayanlar**: Gemini yorumu, netleştirme, Preference Ledger, sohbet geçmişi, `alternative_terms`, sekme davranışı.
- `clarification` sınıfı tek cümlelik sorgudur. Çok turlu davranış ve konu sızıntısı **ölçülmüyor**.
- `home` (`/?q=`) yolu bu A/B'de koşulmadı.
- Bu benchmark gerçek sohbet kabul testinin yerine geçmez.

## 4. Dondurulmuş CI kataloğu nasıl seçiliyor?

- `gateQueries`: tüm regresyon sorguları + kategori başına 4 dev sorgusu; holdout'a dokunulmaz (`gate.ts:27`).
- `frozenCatalogFrom`: bu sorguların **mevcut aramanın döndürdüğü** kartları, başlığa göre tekil (`gate.ts:42`).
- **Aramanın bulamadığı doğru ürünler dahil değil.** Kapı sıralama ve eleme gerilemesini yakalar, aday üretimi (recall) iyileşmesini veya kaybını ölçemez.
- Tohumda marka, kategori, fiyat geçmişi, yurt dışı kökeni ve vektör yok; anlamsal hat çalışmaz.
- Durum: fikstürler henüz üretilmedi, test dosyası commit edilmedi. **CI'da şu an kapı yok.**
- Gerekli ek: aramadan bağımsız seçilmiş pozitifler ve zor negatifler (üretimden salt okunur, başlık örneklemesi).

## 5. "Yeterli ana ürün" koşulu; 0, 1, 3 ana üründe ne oluyor?

Koşulun gerekçesi: kural yanlış sınıflarsa liste boşalmasın (`search-sql.ts:86`, `522-531`). SQL aşamasında 3'ten az ana ürün varsa hiçbir şey elenmez.

Sohbet yolunda ise ardından #598 koruması çalışır (`fallback/pipeline.ts:153-154`):

| Ana ürün | Kuralın tanıdığı aksesuar | Kuralın tanımadığı aksesuar |
|---|---|---|
| 0 | liste boşalır, fallback sürer | gösterilir |
| 1–2 | yalnız ana ürünler | gösterilir |
| 3+ | yalnız ana ürünler | gösterilir |

Sorun eşik değil **sınıflandırma kaçağıdır**. Örnek `televizyon`: ilk 10'da 4 doğru TV; 1–2 ve 7–10. sıralarda askı aparatı ve mini PC.

`/?q=` yolu bu korumayı kullanmıyor; orada SQL koşulu fark yaratabilir, ölçülmedi.

## 6. #598'den farkı ve regresyon riski

- #598: sohbet sayfasında, SQL'den sonra, **sayıdan bağımsız**, başlık koruması.
- Yeni bayrak: SQL'de, sayfalamadan önce, ≥3 koşuluyla; `accessory_rank` sıralaması zaten aksesuarı alta itiyor.
- Sohbet yolunda ölçülen katkı **sıfır**. İkinci bir mekanizma olarak tutulması gereksiz karmaşıklık ve `/?q=` ile `total` sayısında ölçülmemiş risk.
- Öneri: `d58f820e` (ve karar 0305) PR'a alınmasın; iş sınıflandırma kaçaklarına yönelsin.

## 7. CI kalite kapısı eşikleri

- Metrikler: `p10, typeAcc10, leak10, primary10, secondary10, violation10` (`report.ts:504`).
- Kategori toleransı `max(0,03; 0,3/n)`; genel 0,01 (`report.ts:521-549`). Kapı setinde n≈4 olduğundan tolerans 0,075.
- Regresyon sorguları tek tek, toleranssız. Eksik kategori veya sorgu başarısızlıktır.
- Engelleyen: entegrasyon testinde herhangi bir ihlal (henüz CI'da değil, bkz. 4). `BENCH_COMPARE` çıkış kodu 1 verir ama CI'a bağlı değildir.
- **Kapıda olmayanlar:** gecikme, zaman aşımı, sıfır sonuç, mükerrer.
- **Eşikler ölçüm belirsizliğinden türetilmemişti.** A/A koşusu: `anne-bebek` 63,3 → 70,0 (+6,7), `hırdavat` 35,8 → 33,2 (−2,6). Canlı katalog karşılaştırmasında 0,03 toleransı gürültünün altındadır. Dondurulmuş sette anlamsal hat olmadığı için koşu belirlenimci olmalı; iki ardışık koşuyla doğrulanacak.

## 8. AI etiketleriyle sonuçlar ne kadar güvenilir?

- Mutlak değerler (ör. P@10 %64,7) **kanıt sayılmamalı**.
- Aynı desenlerle önce/sonra karşılaştırması yön gösterir; desen hatası iki tarafı aynı etkiler ama bir değişikliğin gerçek kazancını gizleyebilir veya abartabilir.
- Bilinen kusurlar: tuşlu telefon etiketi, kullanılmayan `alternative`, eski sette eksik `secondary`, başlık deseniyle marka/tür tahmini.
- Etiketleyiciler arası uyum ölçülmedi.
- Recall havuzlanmıştır (`report.ts:101`). `recall50` 0,973 → 1,000 artışı iyileşme değil, havuz etkisidir.

## 9. Önce/sonra koşularında ne sabit tutuldu?

| Girdi | Durum |
|---|---|
| Sorgu seti | sabit (sha256 `297a2623…`) |
| Kod paketi | sabit (aynı `.mjs`) |
| Bayraklar | yalnız `SEARCH_ELIGIBILITY_V2` farklı |
| Yayındaki ürün sayısı | ikisinde 27.208.400 (tahmini sayı, anlık görüntü değil) |
| Katalog içeriği | **sabit değil** (canlı) |
| Kural sürümü, sözlük | **kayda yazılmıyor** (oturum başında v10 görüldü) |
| Anlamsal hat | **kararsız**: 61 sorguda eklenen kartlar farklı |
| Önbellek, kur, saklı yorumlar | sabit değil |

Gemini çağrısı yok. Eksikler: kural sürümü, sözlük sayısı ve git SHA koşu kaydına eklenmeli; canlı A/B'de her kol iki kez koşulmalı ya da anlamsal hat kapatılıp ayrı ölçülmeli.

## 10. Production ve gerçek kullanıcı etkisi

- Güvenlik: salt okunur oturum, tek bağlantı, sıralı sorgu, 300 ms ara (`search-benchmark.ts:318-319`). Yazım ve ücretli çağrı yok.
- **Ama aynı VPS, aynı PostgreSQL ve aynı embed-query servisi kullanılıyor.** Her kol yaklaşık 35 dakika sürdü; 4 sorgu 45 saniye boyunca veritabanında çalıştı; arabellek önbelleği de etkilenebilir.
- **Kaynak tüketimi (sar, 14 Aralık):** CPU boşta %99,2'den %86'ya indi (8 çekirdekte yaklaşık 1 çekirdek), iowait %0'dan %2–3'e çıktı.
- **Gerçek kullanıcı gecikmesine etkisi ölçülemedi:** Caddy erişim kayıtlarında koşu penceresinde hiç arama isteği yok (diğer 34 isteğin p95'i 276 ms). "Etkilemiyor" denemez.
- Koşucu artık başka etkin sorgu sayısı `BENCH_MAX_ACTIVE` (3) üstündeyken bekliyor.
- Koşu bittikten sonra yük 0,00; 32 GB belleğin 26 GB'ı kullanılabilir.
- Sonraki koşular: gece saatinde, `docker stats` örneklemesiyle, mümkün olan yerde hedefli `BENCH_IDS` ile.

## Sonradan yapılanlar (aynı gün)

Bu raporun 1, 4 ve 7. maddelerindeki eksikler karar 0304 (güncel hali) ve 0305 ile kapatıldı: ürün düzeyinde etiket, aramadan bağımsız 306 ürünlük katalog, CI'da çalışan kapı ve negatif test. Kök nedenler: karar 0305.

## O anki düzeltme listesi

1. Uygunluk bayrağı commit'ini PR'dan çıkar.
2. Etiket hatalarını düzelt, insan inceleme paketini hazırla.
3. Dondurulmuş sete bağımsız pozitif ve zor negatif ekle, kapıyı CI'da çalıştır.
4. Ölçülen hatalar: TV askı aparatı kaçağı, 45 sn zaman aşımları, `55 inç televizyon` sıfır sonuç.
