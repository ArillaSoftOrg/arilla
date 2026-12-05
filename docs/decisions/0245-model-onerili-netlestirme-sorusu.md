# 0245 — Model önerili netleştirme sorusu ve ortak politika

**Tarih:** 5 Aralık 2026
**Durum:** Kabul edildi (sohbet asistanı planı rev3, C / F2'nin kalanı).
**İlişkili:** 0074 (konuşmalı keşif), 0233 (tur kaydı), 0236 planı F2 (netleştirme kapısı, facet profili 0129).

## Bağlam

Netleştirme kapısı (`CHAT_CLARIFY_POLICY`) yalnızca iki şey yapabiliyordu: bütçe sorusu sormak ya da
modelin gereksiz sorusunu bastırmak. Kullanım amacı, stil ya da alt tür sorusu ancak model doğrudan
`clarify` dönerse soruluyordu; bu durumda politikanın sorunun değerini tartma fırsatı yoktu. Misafir
akışı (`/?q=`) ise ayrı, kural tabanlı bir motorla soruyordu.

## Karar

1. **Model önerisi, ek çağrı yok.** `CHAT_MODEL_QUESTION=on` iken arama turunun şemasına isteğe bağlı
   `suggested_question` eklenir.
   - Biçim: `facet` (`use_case` | `style` | `type`), kısa başlık, 2–5 seçenek.
   - Geçersiz öneri turu reddetmez: yalnızca atılır ve `[sohbet] clarify_policy` izinde sayılır.
   - Model yine yalnızca niyet çıkarır; seçenekler marka, fiyat ya da ürün adı içermez.
2. **Sormaya politika karar verir.** Öneri, seçenekleri eşit paylı bir aday olarak
   `decideClarification`'a girer. İlgi ağırlıkları: `use_case` 0,85, `type` 0,75, `style` 0,55.
   - Bütçe ve öznitelik sorularıyla aynı ölçüye (entropi × ilgi − sürtünme) göre yarışır; bütçe
     önceliği yoktur.
   - Soru yalnızca yeni konuda sorulur; seçenek cevabı mevcut soru akışıyla modele gider.
3. **Sinyaller güçlendi** (`clarification/signals.ts`, iki akış da kullanır):
   - Marka bilinirken "seri + numara" ("iphone 15", "galaxy s24") kesin ürün sayılır.
   - Kapasite/ölçü birimi ("128 gb", "65 w") öznitelik sayılır.
   - Sürtünmeye kelime sayısı eklendi: ikiden sonraki her kelime için `perExtraWord` = 1,0.
4. **Misafir akışı aynı karar.** `CHAT_CLARIFY_POLICY=on` iken ilk turdaki taksonomi sorusu, politika
   "belirgin" diyorsa sorulmaz. Seçenekler ve sonraki turlar değişmez.

## Ölçüm (taslak set, `clarification/eval/policy-eval.test.ts`)

Model çağrısı yok; modelin yaması metinden taklit edilir ve modelin **her** sorguda soru önerdiği
varsayılır (en kötü durum).

| küme | gereksiz soru | gerekli soru kaçırma |
|---|---|---|
| ağırlık öncesi | %32,0 | %0 |
| ağırlık sonrası, taslak etiketler | %0 | %0 |
| ağırlık sonrası, tümü (insan incelemeli dahil) | %0 | %12,5 |

Kaçırılan dört vakanın hepsi "insan incelemesi" işaretli ve yalnızca bütçe veren sorgular
(`20 bin tl altı laptop` gibi). Etiketler taslaktır; ayrım taslak sette kelime sayısıyla çok net
olduğu için gerçek trafikte daha zayıf olabilir.

## Reddedilen

- **Soru için ikinci model çağrısı:** maliyet ve gecikme; aynı çıktı yeterli.
- **Misafir motorunu tamamen politika + facet profiline taşımak:** URL durumlu, taksonomi seçenekli
  motorun yeniden yazımı; tek kullanıcılı dönemde değer/risk oranı düşük. Karar ortak, seçenekler ayrı.
