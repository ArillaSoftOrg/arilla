# 0312 — Director tek karar noktası, tipli `moves[]` ve ortak `segments[]` sözleşmesi

> Karar 0348 ile değişti: `research` ve `evaluate` zorunlu `goal` alanından türer; benzerini istemek araştırmadır.

Durum: uygulandı, bayrak arkasında (`CHAT_DIRECTOR=on` + `CHAT_DIRECTOR_USERS`; varsayılan KAPALI, genel açılış yok).
Bağlı kararlar: 0275 (yönlendirici), 0283 (netleştirme), 0302/0307 (danışman, iddia türleri), 0308 (rehber), 0310 (tek sorumluluk), 0311.

## 1. Sorun
Yorumlayıcı (niyet) ve araştırma yönlendiricisi iki ayrı model çağrısıydı; ikisi de "bu mesajla ne yapılır"ı
kısmen karara bağlıyordu. Sonuç: bütçe/Pa turları 3 çağrı gösterdi, karar çakışması, regex ön süzgeci, hata
durumunda araştırmaya düşme.

### "Neden 3 çağrı raporlandı?" (bütçe değişikliği ve Pa turları)
Eski yolda tur = (1) yorumlayıcı `chat_turn` + (2) AYRI yönlendirici `chat.research` + (3) Composer
`chat_analysis`. `chat_turn.model_calls < 2` sayacı yalnız 1 ve 3'ü sayar (sohbet sınıfı = 2 mantıksal); yönlendirici
çağrısı araştırma bütçesine yazıldığı için bu sayaçta görünmez ama `api_usage`'ta ayrı satırdır → toplam 3.
Bu bir ihlal değil, ama "tur başına 2 çağrı" hedefini toplamda aşıyordu. Director açıkken yönlendirici çağrısı YOKTUR:
tur = yorumlayıcı/Director + Composer = 2 mantıksal.

## 2. Karar
1. **Director = yorumlayıcı çağrısı.** Aynı çağrıya `shown_products` (kayıtlı katalog kanıtı: başlık — fiyat (mağaza)) ve
   `research_available` girer; model niyet yaması + rehber + soru ile birlikte tipli **`moves[]`** döner:
   `inform | ask | search | compare | answer_shown | research | none`. Uyumlu birden çok hamle aynı turda olabilir.
   Yeni paralel karar motoru yok: hamleler mevcut `action/question/guidance/answer` alanlarının tipli kaydıdır;
   yalnız `research` akışı değiştirir (koşu kuyruğa alınır). IntentV2 (`relation/carry/reset`), ledger, qualification
   ve arama hattı DEĞİŞMEZ.
2. **Yapısal hamle doğrulaması** (`chat/director/moves.ts`, kelime listesi yok): araştırma kullanılamıyorsa, derinlik
   yoksa ya da aynı turda soru soruluyorsa `research` düşer; kanıtsız `answer_shown`, yinelenen/fazla hamle düşer.
   Düşen hamle turu düşürmez.
3. **Araştırma yürütme:** Director kapsamı (`light|full`) ve bağımsız soruyu verir (`research_run.plan.decided`);
   motor yeniden karar vermez, yalnız planlar (plan/okuma/yazma çağrıları araştırma bütçesinde, mevcut izin ve
   sınırlarla). Hata/belirsizlikte araştırma BAŞLAMAZ (fail closed).
4. **Ortak `segments[]`** (`chat/segments/segments.ts`): P ürün olgusu · S satıcı iddiası · C hesaplanan · G genel ·
   I koşullu çıkarım · U kullanıcıya özgü · E haricî. Mevcut doğrulanmış çıktılardan (advisor `claims`, `guidance`,
   araştırma raporu) türetilir; parça-düzeyinde yapısal denetim (kanıt/kaynak/çekince/sunucu-kurulum/G→P sızıntısı).
   Kayıt biçimi DEĞİŞMEZ → eski sohbetler, paylaşım ve geri alma aynen çalışır. Bir geçersiz parça yalnız kendini düşürür.
   **Yapısal denetim anlamsal doğruluk garantisi değildir.**
5. **Çağrı muhasebesi** (`chat/accounting.ts`, şema değişikliği yok): bütçe sınıfı `operation`'dan türetilir:
   `chat` (chat_turn + chat_analysis; tur başına en çok 2 MANTIKSAL), `research` (chat.research, chat.research_search;
   ayrı sınırlı bütçe), `shadow` (`*.shadow`; ayrı sayaç/tavan, kullanıcıya hak düşmez). Mantıksal çağrı ≠ fiziksel
   istek (retry fiziksel satırı artırır, mantıksalı değil); fallback ancak toplam tavanı aşmıyorsa ek çağrı yapar.

## 3. Eski cevap motorlarının sorumluluk haritası
| Bileşen | Önceki sorumluluk | Şimdi (Director açık) | Rollback (bayrak kapalı) |
|---|---|---|---|
| Yorumlayıcı | niyet + kısa mesaj + rehber | **Director**: niyet + `moves[]` + rehber + soru | eski davranış aynen |
| Araştırma yönlendiricisi (`directTurn`) | araştırma/soru/arama kararı + plan | KALKTI (karar `moves`'ta; plan motorda) | çalışır |
| 0203 Answer Engine | gösterilen ürünlerden cevap (`answer` eylemi) | değişmedi; maliyet kapısı regex'i korunur; doğrulanamazsa + rehber varsa genel bilgi (0311) | aynı |
| Advisor/Composer (`chat_analysis`) | ürüne özgü seçim/gerekçe/rehber | değişmedi; parça türü sayımı loglanır | aynı |
| Modelsiz yorum | yedek | değişmedi (yalnız rehber yokken) | aynı |
| Araştırma motoru | plan + okuma + yazma | plan kapsamı Director'dan gelir; bütçe/izin aynı | aynı |
Regex ön süzgeçleri (`looksLikeResultQuestion`, `looksLikeResearchQuestion`) KARAR vermez, yalnız maliyet kapısıdır;
Director açıkken araştırma tarafı hiç çalışmaz.

## 4. Rollback ve uyumluluk
Bayrak kapanınca eski yol (ayrı yönlendirici) aynen çalışır; hiçbir kod yolu silinmedi. Yeni alan yalnız
`research_run.plan.decided` (JSON içinde, eklemeli); eski satırlar etkilenmez. Eski yol, yeni yol gerçek kabulden
geçip ayrı bir kararla onaylanmadan KALDIRILMAZ.

## 5. Bilinen sınırlar
- G (genel bilgi) olgusal doğruluğu doğrulanmaz; sunucu yalnız ürün/fiyat/tarih/kimlik/bağlantı sızıntısını yakalar.
  Modelin kendi kuralını ihlal ettiği (kesin oran/çarpan) örnekler gözlendi (gerçek-model ölçümü, rapor). Zamana
  duyarlı kalıp tespiti kelime listesi gerektirdiğinden eklenmedi; `volatile/high_stakes` etiketi modele bağlı kalır.
- Katalogda yalnız başlık+fiyat olan ürünlerde (S10/S10+ farkı, sessizlik) Director araştırmayı seçer: veri sınırı.
- Arama zaman aşımları/retrieval gürültüsü bu kararın kapsamı dışıdır (Terminal 2).

## 6. Reddedilen
- Ayrı "Director" çağrısı eklemek (3. çağrı; tavanı bozar). - Yönlendiriciyi tutup yorumlayıcıyı ona bağlamak
(iki karar noktası). - Regex ile araştırma kararı. - Kayıt biçimini değiştirip `segments`'i saklamak (eski sohbet ve
paylaşım uyumu riski; türetme yeterli).

## Ek (canlı kabul bulgusu): Director rehberi tekrar önleme
Canlıda lidar/kamera açıklamasından hemen sonraki bütçe turunda Director aynı açıklamayı başka sözlerle yineledi:
tekrar önleme yalnız Composer rehberindeydi. Düzeltme: sohbette ZATEN verilen rehber (`loadEarlierGuidance`) modele
`earlier_guidance` olarak girer ("tekrar etme, yeni noktaya özgü ol, katkı yoksa boş") ve sunucuda
`dropRepeatedGuidance` Director rehberine de uygulanır. Sınır: örtüşme ölçüsü sözcük kümesi benzerliğidir; anlamca
aynı ama sözcükçe farklı yinelemeyi yakalamayabilir.

## Ek: eski yönlendirici yolu kaldırıldı
Geri alma yolu olarak tutulan eski yönlendirici yolu 0320 ile kaldırıldı; "Director kapat" artık araştırmasız temel sohbettir.
