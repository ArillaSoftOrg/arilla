# 0234 — Sohbet turu model çağrı bütçesi: 0 / 1 / 2

**Tarih:** 1 Aralık 2026
**Durum:** Kabul edildi (5 Aralık 2026, kullanıcı onayı; sohbet asistanı planı rev3, E). CLAUDE.md kural 1
güncellendi. Uygulama: `packages/core/src/chat/analysis.ts`, bayrak `CHAT_ANALYSIS` (varsayılan kapalı).
**İlişkili:** 0074 (konuşmalı keşif, mesaj başına tek çağrı), 0203 (kanıtlı cevap), 0233 (tur kaydı,
snapshot), sohbet asistanı planı rev2 K1.

## Bağlam

Bugün turda tek Gemini çağrısı var ve aramadan **önce** yapılıyor (0074). Model yalnızca niyet çıkarıyor;
yeni bir aramanın gerçek sonuçlarını göremiyor. Sonuçlar üzerine değerlendirme yalnızca 0203 cevap
modunda, mevcut niyetle önceden çekilen en fazla 8 ürünle yapılabiliyor. Öte yandan 0233 ile filtre,
fiyat ve sıralama değişiklikleri artık modele gitmiyor; bu turlar 0 çağrılı.

## Seçenekler

| Mimari | Ne zaman | Kalite | Gecikme | Maliyet |
|---|---|---|---|---|
| **0 çağrı** | yapılandırılmış aksiyon, sıralama/görünüm, deterministik netleştirme yanıtı | niyet hatası en düşük | ilk ürün = arama | 0 |
| **1A: yalnız niyet** (bugün) | serbest metin | yeni arama için gerçek sonuç görülmez | +Gemini (p50 ≈ 1,3 sn) ilk üründen önce | 1× |
| **1B: yalnız grounded analiz** | niyet deterministik çözüldü, değerlendirme isteniyor | gerçek snapshot üzerinde | ürünler beklemez; metin +≈1,5 sn | 1× |
| **2: niyet + grounded analiz** | karmaşık niyet **ve** değerlendirme değeri olan sonuç | en yüksek | ilk ürün = Gemini₁ + arama; metin +Gemini₂ | 2× (yalnız bu turlarda) |

## Önerilen karar

1. **Uyarlanabilir bütçe:** tur başına en fazla 2 model çağrısı. Her çağrının bir gerekçe kodu vardır.
   Ortalama çağrı/tur 1,0'ın altında kalmalıdır; ölçülemiyorsa ikinci çağrı açılmaz.
2. **Çağrı türleri ayrı ölçülür:** `api_usage.operation` = `chat_intent` | `chat_analysis`.
   Günlük tavanlar ve kullanıcı başına saatlik tavan ayrıdır; tavan mesaj değil **çağrı** sayar.
3. **`chat_analysis` sınırları:**
   - yalnızca hazır (`ready`) snapshot üzerinde çalışır;
   - ürün, fiyat ya da kimlik üretmez, yalnız snapshot kimliklerine atıf yapar;
   - her paragraf 0203 doğrulayıcısından geçer, geçmeyen gösterilmez;
   - ürünleri ve ilk sonuç ızgarasını **bekletmez** (aşamalı yanıt).
4. **Ne zaman çalışır:** geniş sonuç, açık değerlendirme ya da karşılaştırma isteği. Filtre, sıralama ve
   görünüm aksiyonlarında çalışmaz.
5. **Tavan ve geri dönüş:** tur kaydındaki `model_calls` (0233, en fazla 2) iki çağrıyı da kapsar.
   Analiz çağrısı başarısız olursa modelsiz özet (`buildResultCommentary`) gösterilir.
6. **CLAUDE.md kural 1:** "Konuşmalı keşif" istisnasına eşleşen metin eklenir: "mesaj başına en fazla iki
   çağrı; ikincisi yalnızca doğrulanmış snapshot üzerinde değerlendirme".

## Aktivasyon (onaydan sonra, sırayla)

1. Bayrak `CHAT_ANALYSIS` (varsayılan kapalı) + kullanıcı listesi (0203 örüntüsü).
2. Önce 1B (niyet modelsiz çözüldüğünde tek analiz çağrısı); ölçüm: çağrı/tur, token, ret oranı.
3. Sonra 2 çağrılı turlar; kabul: çağrı/tur ≤ 1,0, doğrulayıcı ret oranı ≤ bugünkü, uydurma ürün/fiyat 0,
   ilk ürün gecikmesi farkı ≤ 50 ms.

## Reddedilen

- **Her turda iki çağrı:** maliyet iki katına çıkar, filtre turlarında değer yok.
- **Tek çağrıyı aramadan sonraya taşımak:** niyet çıkarılmadan arama yapılamaz; belirsiz sorguda yanlış
  arama + boşa giden değerlendirme.
- **Model çıktısını doğrulamadan göstermek:** 0203 ve "model ürün/fiyat üretmez" kuralıyla çelişir.

## Uygulama notları (5 Aralık 2026)

- **Tek çalıştırma:** analiz `chat_turn_result` içinde `analysis:1` görünüm satırıdır (rastgele
  belirteçli talep, 0233). İkinci çağrı hakkı `UPDATE chat_turn SET model_calls = model_calls + 1
  WHERE model_calls < 2` ile atomik alınır.
- **Tavanlar:** günlük `CHAT_ANALYSIS_DAILY_CAP` = 1500 HTTP denemesi (Redis; Redis yoksa analiz
  yapılmaz). Kullanıcı başına saatte 20 çağrı. Tek deneme, 12 sn zaman aşımı.
- **Tetik:** yalnızca serbest metin turunun varsayılan sekmesinde, en az 12 sonuç ya da açık
  değerlendirme/karşılaştırma isteği varsa (en az 3 sonuçla).
- **Akış:** sayfa sonuçları gönderdikten sonra `after()` ile başlar. İstemci kısa yoklamayla (1,5 sn,
  en çok 25 sn) okur; hazır değilse hiçbir şey göstermez. Modelsiz değerlendirme (0201) her zaman
  ekrandadır.
- **Ölçüm:** `chat_turn_metric` (`kind = view`, `route = analysis`) satırı süre, çağrı ve token taşır.
  `[sohbet] analysis` izi yalnızca tutulan/atılan paragraf sayısıdır.
