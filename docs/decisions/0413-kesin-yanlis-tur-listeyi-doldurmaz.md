# 0413: Kesin yanlış ürün türü ile düşük uygunluk ayrılır; atlanan araştırma başarısızlık değildir

Durum: kabul. Karar 0322'nin ("aksesuar ELENMEZ, ana ürünlerin altına iner") genel ilkesi aynen kalır; yalnız elle
seçilmiş, ayrı ayrı ölçülmüş tür×sınıf çiftleri için kesin eleme eklenir.

## Gözlem

1 Ocak 2027 canlı sohbet testi ("Tyler Durden kombini" → "Gözlükten başlayalım" → "Direkt bak bul gözlüğü"): harici
sonuç listesinde gözlük kılıfı ("...Glasses Case...Storage Box...") 5. sırada gösterildi. Kural setinde gözlük türü
yoktu; "gözlük kutusu/zinciri/bezi" gibi Türkçe bakım ve taşıma ürünleri hiçbir sınıfa bağlı değildi ve
`fitLiveProducts` aksesuarı yalnız aşağı indirip listeye alıyordu.

Araştırma koşusu `skipped` (gerek yok / sorgu çıkmadı) olduğu hâlde web bunu "Araştırmayı tamamlayamadım" diye
gösteriyordu; mobil aynı durumda sessizdi.

## Ölçüm: genel parça/aksesuar sinyali KESİN sayılamaz

İlk taslak, ana ürün sorgusunda `accessory_or_part`, `theme_word` ve `rule_demoted` nedenli ürünleri elemekti.
Etiketli kayıtta (gate-baseline 500 kart × 51 sorgu, `labeled-catalog.json`, `ai_preliminary`) ölçüldü:

| | |
|---|---|
| Elenen | 44 |
| Doğru (gerçekte aksesuar/parça/başka) | 34 |
| **Yanlış (gerçek ana ürün)** | **10** |

Yanlış elemeler: "Bluetooth-**compatible** ... Headphones" (genel "compatible" sözcüğü), "Lelas **Fur** 1447 Parfüm"
(Almanca "für" kalıbı marka adına takıldı), "HEPA **Filtreli**", "Yıkanabilir **Filtre**", "Turbo **Başlık**" süpürgeleri
(özellik sözcükleri). Kesinlik yaklaşık %77: sert eleme için yetersiz. Bu sinyaller bu yüzden **yalnız aşağı indirir**
(0322 davranışı aynen). Bu bulgular kalıcı olarak `live-fit.test.ts` içinde "geçerli ama belirsiz ürün elenmez"
testleriyle kilitlidir.

## Karar

- **İki katman.** *Kesin yanlış tür* = kural setinde `hard_exclude` olan tür×sınıf çifti; ana ürün sorgusunda her zaman
  elenir ve sonuç yoksa boş durum gösterilir. *Düşük uygunluk* = diğer her şey (genel parça/aksesuar tespiti,
  `soft_penalty`, belirsiz sınıf): mevcut davranış, ana ürünlerin altına iner.
- **Gözlük (ilk çift).** Yerleşik sete `eyewear` türü ve yalnız o türe bağlı `eyewear_accessory` sınıfı (kutu, kese,
  temizleme bezi, zincir, burun pedi...) eklenir; `case` sınıfı türe bağlanır. `eyewear:case` ve
  `eyewear:eyewear_accessory` `hard_exclude`'dur. Mekanizma kategori-bağımsızdır: yeni çift, ölçülerek ve ayrı ayrı
  `HARD_PAIRS`'e (ya da yönetim panelindeki kural setine) eklenir. Karakter, film ya da kombine özel kural yoktur.
- **Aksesuar sorgusu bozulmaz.** Kullanıcı sınıfı açıkça isterse ("gözlük kılıfı", "gözlük zinciri") sorgu aksesuar
  kipine geçer ve kural hiç uygulanmaz.
- **Etki ölçümü.** Yeni tür ve kurallar kayıtlı 500 kart × sorgu içinde 0 kartın sonucunu değiştirdi.
- **Araştırma durumu.** `skipped` başarısızlık değildir. Karar `standaloneResearchNote` (core, saf) ile verilir; web ve
  mobil aynısını kullanır: gizlilik süzgeci durdurduysa düzeltme notu, gerçek başarısızlıkta "tamamlayamadım", atlanan
  koşuda not yok.

## Reddedilenler

- Genel parça/aksesuar ve `rule_demoted` nedenlerini her ana ürün sorgusunda elemek: yukarıdaki ölçüme göre %23 yanlış eleme.
- `PARTS` sözlüğüne genel "kutu/kutusu" eklemek: "çikolata hediye kutusu" gibi ana ürünleri eler; tür-bağlı sınıf kullanıldı.
- Gözlük için ayrı yama ya da karakter/kombin anahtar kelimesi: CLAUDE.md "kategoriye özel çözüm yok".

## Açık bulgular (bu kararın kapsamı dışında, ayrı iş)

`accessory.ts` içindeki üç kesin olmayan kalıp yalnız aşağı indirmeyi değil, kimlik kararını (`identity.ts`) ve güvenli
karşılaştırmayı (`safe-compare.ts`) de etkiler: çıplak "compatible/suitable", Almanca "für" (katlanmış "fur") marka
adlarında, ve özellik sözcüğü olarak geçen "filtre/başlık". Düzeltme kendi ölçüm ve regresyon setiyle yapılmalıdır.

## Etkiler ve sınırlar

- Üretimde DB'de yayımlanmış bir kural sürümü etkinse yerleşik set yalnız yedektir; yeni tür ve sınıf için yönetim
  panelinde "yerleşik seti taslağa al" ve yayın gerekir (ayrı adım, bu PR yayın yapmaz).
- `docs/eval-data/rule-head-parity.json` yerleşik set değiştiği için yeniden üretildi (Python ürün rolü işiyle eşdeğerlik).
- Katalog tarafı `bench:search` dolu bir katalog gerektirir; `short-gozluk` sorgusu artık `regression` olarak işaretli.
