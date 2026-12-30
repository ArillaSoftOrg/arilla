# 0356: Merkezi dış keşif kararı: gölge mod ve çevrimdışı kalibrasyon

Durum: kabul (yalnız gölge mod). Üretimde HİÇBİR davranış değişmez; otomatik dış arama bu kararla AÇILMAZ.

## Karar

Katalog, Google Shopping (SerpApi) ve Gemini grounding tek bir saf karar fonksiyonuyla yönetilecek
(`packages/core/src/external-discovery/`). Bu aşamada fonksiyon yalnız GÖLGE modda hesaplanır ve loglanır:

- **Roller.** Ürün bulma ihtiyacında Google Shopping önceliklidir. Gemini grounding yorum, inceleme ve bilgi
  araştırması içindir; ürün bulmada yalnız Shopping kullanılamıyorsa ve politika izin veriyorsa yedektir. Bir turda tek
  sağlayıcı seçilir (çift ücretli arama yok).
- **Benzer ürün başarı değildir.** Katalogda benzer ürün bulunması istenen kimliğin bulunduğu anlamına gelmez
  (`identity.ts`): istenen kimlik (fotoğrafta güvenle okunan marka+model, metinde model kodu, linkte çözümlenmiş
  kaynak) katalogda aynı model olarak bulunmadıkça "kimlik kaçırma" sayılır. Aksesuar, başka hat/kapasite, başka
  model ve başka marka kimliği DOĞRULAMAZ. Varyant ve aksesuar denetimi harici ürünlerde zaten kullanılan saf
  modüllerdir (`live-variant.ts`, `live-title-fit.ts`); kategoriye özel kural yoktur.
- **Açık internet talebi bozulmaz.** Açık talepte karar, mevcut koruma sırasıyla (`decideLiveSearch`: erişilemez >
  aynı istek yapıldı > sohbet tavanı) birebir aynıdır; otomatik kota ve politika ona dokunmaz (testle kilitli).
- **Tetikleyiciler (otomatik aday).** Kimlik kaçırma > bütçeye uyan ürün yok. Genel "katalog yetersiz" tetiği (C-1)
  güvenilir bulunmadığı için varsayılan KAPALI; yalnız "olsaydı" olarak raporlanır (`broadWouldTrigger`).
  Kesilmiş (`unknown`) katalog aramasında kimlik kaçırma iddia edilmez (karar 0206/0226 ilkesi).
- **Gölge kaydı.** `CHAT_EXTERNAL_SHADOW=on` + `CHAT_EXTERNAL_SHADOW_USERS` (varsayılan kapalı; `*` = herkes). Tek log
  satırı `[sohbet] external-shadow`: yalnız türler, sayılar ve sabit kodlar; sorgu, başlık, marka, model, link ya da
  kullanıcı kimliği YOK (testle doğrulanır). Aynı sohbet mesajı için tek kayıt (Redis `SET NX`, 24 sa; Redis yoksa
  kayıt yazılmaz). Sağlayıcı, ağ, model ve DB yazımı yoktur; hata çağıranı etkilemez.
- **Kapsam.** Metin ve fotoğraf: `chat-results.tsx` (katalog sonucu bu istekte hesaplandıysa); link: `chat-link-results.tsx`
  (kimlik kanıtı çözümleme listelerinden, karar 0035). Mevcut yönlendirme, grounding ve Shopping akışları değişmedi.

## Çevrimdışı ölçümler (güncel main, kayıtlı veri; DB'li C-1 koşusu YENİDEN KOŞTURULAMADI)

Veri: dondurulmuş 51 sorgu, 306 ürünlük katalog, `ai_preliminary` etiketler; kartlar `exact` varsayılır (alt sınır).
`calibration.test.ts`:

| Ölçüm | Sonuç |
|---|---|
| Normal koşu (gerçek > karar) | yeterli>yeterli 41, yetersiz>ince 3, ince>yeterli 2, ince>ince 4, yetersiz>yeterli 1 |
| Sağlıklı sorguda sahte "yetersiz" | 0 (kredi israfı yok) |
| Genel (C-1) tetik | 0 ateşleme; gerçek yetersiz 4 sorgudan (phone-smart, drill, scooter, stroller) 0'ı yakalandı |
| İyimser hatalar (gerçek ince/yetersiz ama "yeterli") | battery-11, drill, shoelace |
| Bütçe %25 | TP 4, FP 0, FN 7, TN 36 (kesinlik 1,00; duyarlılık 0,36) |
| Bütçe tabanı | 50/51 ateşler; kaçan: stroller (belirsiz ürün, karar C) |
| Kimlik senaryoları | 36 senaryo, ≥12 ürün ailesi, üç kaynak; bulunan kimlik tetiklemez, benzer/aksesuar/varyant çelişkisi tetikler |

Çıkarımlar:
- C-1'in "genel tetik güvenilir değil" sonucu bugünkü kodla da geçerli. Tetik eşiğini ayarlamak yerine nedenleri
  (arama geri çağırma, kural setinin tanımadığı türler) giderilmeli; politika bu yüzden kapalı.
- C-1'in 51 sorgusunda model düzeyi sorgu YOKTUR (kimlik tetiği bu kümeyle ölçülemez); bu boşluk kimlik senaryolarıyla
  kapatıldı. Senaryo başlıkları sentetiktir; gerçek katalog üzerinde doğrulanmadı.
- Bütçe %25 duyarlılığı C-1'in DB'li sonucundan (1,00) düşüktür: kayıtlı veri `tier`/`relaxed` taşımaz, bu yüzden
  doğrudan karşılaştırılamaz.

## Bilinen sınırlar (bu karar çözmez)

- Metinde sade sayılı model adı ("iphone 15") yalnız marka biliniyorsa kimlik sayılır; marka yoksa görülmez.
- Aksesuar sözlüğü sınırlı ("Tuş Kapağı" tanınmaz); tanınmayan aksesuar başlığı "exact" görünür.
- `chat/image-identity.ts` `identityWords` Türkçe harfleri bölüyor ("kişilik" → "ki","ilik"). Bu modülde kullanılmaz;
  0340'ın tam ürün kademesi aynı sorunu taşır (düzeltme bu karar kapsamında DEĞİL).
- Fotoğraf: `image_identity` (marka, model, güven) saklanmıyor; `exactQuery` yoksa nedeninin "düşük güven" mi "model
  yazmadı" mı olduğu ayırt edilemez.
- Gölge modda kredi, kota ve sohbet tavanı DEĞERLENDİRİLMEZ (`guardsEvaluated: false`); bunun için sağlayıcı
  katmanına salt okunur bir sayaç arayüzü gerekir (`isolation.test.ts` sağlayıcı/kota modüllerinin içe aktarılmasını yasaklar).

## Reddedilenler

- Otomatik aramayı bu aşamada açmak: ölçüm kayıtlı veriyle sınırlı, DB'li yeniden koşu ve gerçek gölge verisi yok.
- Genel "katalog yetersiz" tetiğini açmak: C-1 ölçümü güvenilmez buldu; bugünkü kayıtlı veri de aynısını gösteriyor.
- Kimlik için kategoriye özel kural ya da kelime listesi: model işareti (harf+rakam), varyant ve aksesuar denetimi genel.
- Gölge kaydına sorgu/başlık eklemek: karar 0323 ve CLAUDE.md kural 3.

## Geri alma

`CHAT_EXTERNAL_SHADOW=` boş: kancalar hiçbir şey yapmaz. Kod geri alınırsa kalıcı veri yoktur.
