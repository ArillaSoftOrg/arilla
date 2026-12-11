# 0283 — Uyarlanabilir netleştirme motoru

Durum: uygulandı, bayrak arkasında (`CHAT_CLARIFY_V2=off|shadow|on`, varsayılan kapalı). Üretimde
açılmadı; açılış ayrı onaya bağlıdır.

## Karar
Soru sorma kararı tek noktada verilir (`chat/next-step.ts`, `decideNextStep`). Yorumlayıcının
sorusu, modelin önerdiği soru, katalogdan türetilen soru ve (araştırma açık kullanıcıda)
yönlendiricinin (0275) sorusu AYNI aday havuzuna girer; havuz mevcut puanlama çekirdeğiyle
(`decideClarification`: entropi × ilgi − sürtünme) değerlendirilir. Yeni bağımsız karar verici,
yeni model çağrısı, kategori→soru tablosu ve sabit soru sırası yoktur; kodda kategori adı geçmediği
bir bekçi testiyle (`next-step.test.ts`) denetlenir.

- **Tercih defteri** (`clarification/ledger.ts`, `ledger-events.ts`): konuşmadan türetilir,
  migration yoktur. Cevaplanan / atlanan / devredilen ("fark etmez", `any` seçeneği) facet'ler ve
  niyette zaten söylenenler yeniden sorulmaz. Gerçek tekrar, aynı facet'in seçenek örtüşmesiyle
  (≥ %50) ayırt edilir; ana tür seçildikten sonra alt tür sorusu (farklı seçenekler) tekrar sayılmaz.
  Konu değişince defter sıfırlanır; kullanıcı istediği an serbest metinle tercihini değiştirebilir.
- **Soru sözleşmesi v2** (`chat/contract.ts`): `facet` (serbest ad), `mode` (single | multi | open),
  `importance`, seçenek başına `share` ve `any`. Hepsi opsiyonel; eski kayıtlar aynen okunur.
  Model şeması yalnız bayrak açıkken genişler. Model payı/önemi tahmindir: sınırlanır
  (tek pay ≤ 0,8; önem ≤ 0,95).
- **Çoklu seçim**: `option` mesajı `values` taşır; sunucu soruya karşı doğrular (yalnız `multi`,
  tekrarsız, "fark etmez" seçilirse diğerleri atılır). Yeni mesaj türü ve migration yoktur.
- **Bağlam duyarlı sıralama**: katalogdan gelen fiyat bandı, bağlama duyarlı bir soru (model /
  yönlendirici) varken ikinci planda kalır (ilgisi yarıya iner); gerekçe: bantlar geniş kapsamın
  yüzdeliklerinden hesaplanır, ihtiyaç/tür belli olmadan anlamsızdır. Kelime sayısı sürtünmesi
  kullanıcının yazdığı metinden alınır, seçeneklerle uzayan birleşik sorgudan değil.
- **Bütçe bandı güveni** (`clarification/options.ts`): katalog bandı yalnız yeterli örneklem ve
  makul yayılım varsa; model TL bandı önerirse tutarlar doğrulanır (artan, her etikette tutar) ve
  geçerliyse katalog bandının yerini alır.
- **Soru paneli** (`apps/web/app/sohbet/chat-question-panel.tsx`): numaralı satırlar, isteğe bağlı
  açıklama, çoklu seçim, satır içi serbest cevap, atlama, 1–9 kısayolu; yalnız `on` iken.
- Mesaj şablonu yoktur: model `clarify` dediyse kendi mesajı, değilse soru başlığı kullanılır.

## Ölçüm ve sınırları
`clarification/eval/replay*.test.ts`: 14 senaryo, 27 tur, SAHTE model. Bugünkü kapı 16/27, yeni
karar noktası 26/27 doğru (yanlış facet 6 → 0, kaçırılan gerekli soru 5 → 1, gereksiz soru 0,
tekrar 0). Bu sayılar GERÇEK model kalitesinin kanıtı değildir: model çıktıları (özellikle
`importance`) taklittir, senaryo etiketleri yapay zeka taslağıdır ve bazı beklentiler motor çıktısı
görüldükten sonra "kabul edilebilir alternatif" (`alt`) ile genişletilmiştir. Kalan kayıp: uzun
sohbet cümlesinde kelime sayısı sürtünmesi soruyu bastırır (`topic-switch-resets#2`). Gerçek model
doğrulaması ücretli koşu gerektirir ve ayrı onaya bağlıdır.

## Ertelenenler
- Kategori ağacı çocuklarının yorumlayıcıya ipucu olarak verilmesi (ek veritabanı sorgusu; ayrı ölçüm).
- Kelime sayısı yerine kısıt sayısına dayalı belirginlik.
- Kalibrasyon seti: gerçek model çıktısıyla `eval/policy-set.ts` genişletmesi.

## Reddedilen
- Kategoriye özel soru tabloları ve zorunlu sıra (bakım yükü, kategori dışına taşmaz).
- Yönlendiriciyi (0275) ayrı karar olarak bırakmak (çift karar sorunu).
- Ayrı "need" slotları (0262'de reddedilmişti).
- Yeni mesaj türü / migration (çoklu seçim `option` mesajının `values` alanıdır).
