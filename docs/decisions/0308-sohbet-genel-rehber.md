# 0308 — Sohbette genel rehber: Director çağrısına doğrulanmış genel bilgi parçaları

Tarih: 2026-12-15 · Durum: kabul (kod, varsayılan KAPALI; yalnız test hesabı)
İlişkili: 0074, 0234, 0283, 0302, 0307 (bu PR 0307'nin üzerine kuruludur: `Depends on #644`).

## Sorun

Kullanıcı "powerbank" yazınca sistem kapasite soruyor ya da ürün listeliyor; seçim ölçütleri hakkında
genel bilgi vermiyor. Doğrulanmış nedenler: yorumlayıcı "niyet çıkarıcı" ve `message ≤400 kr / 1–3 kısa cümle`;
danışmandaki tek genel alan `advice` (≤380 kr, rakamsız/markasız); netleştirme dalı yalnız soru kartı taşır.

## Karar

1. **Aynı çağrı, ek alan.** Niyet çağrısının çıktısına kök alan `guidance: [{kind, text}]` eklenir
   (`chat/guidance/guidance.ts`). Çağrı sayısı, günlük/kullanıcı tavanları, `api_usage` değişmez. Çıktı
   tavanı bayrak açıkken 768 → 1.600. Rehber `clarify` ve `search` turlarında birlikte yazılabilir; soru
   sorarken de bilgi verilir.
2. **Serbest genel bilgi.** Marka, teknoloji, model ailesi, rakam ve birim genel bilgide serbesttir.
   Yeni yasak kelime listesi yoktur. Yasak olan: gösterilen/katalogdaki belirli bir ürüne ya da teklife
   bağlanan doğrulanmamış iddia ve değişken bilgi.
3. **Etiket tek başına yetmez.** Model `kind` verir (`general | about_shown | volatile | high_stakes`);
   yalnız `general` etiketliler adaydır. Sunucu parçayı BAĞIMSIZ sınıflandırır, kelime listesiyle değil
   yapıyla: ürün kimliği (`pN`), gösterilen ürün başlığıyla ardışık sözcük/model kodu örtüşmesi, TL
   tutarı, açık yıl, bağlantı/HTML, arayüz kuralları (0302 ile aynı). Etiket ile sunucu çelişirse parça
   düşer. Bilinmeyen etiket en sıkı sınıfa sayılır.
4. **Değişken ve yüksek riskli bilgi.** `volatile`/`high_stakes` parçaları için bu aşamada doğrulayıcı
   yoktur (haricî kaynak hattı yasal onaya bağlıdır); gösterilmez. Genel açılıştan önce kategori-duyarlı
   ihtiyat politikası ayrı karardır.
5. **Yayın sırası.** Rehber kaydedilmeden önce doğrulanır; SSE önizlemesi yalnız eskisi gibi kısa mesajı
   taşır, rehber taşımaz (doğrulanmamış iddia önceden gösterilmez). Parça başına düşme: tek parça
   geçmezse diğerleri kalır; hiçbiri geçmezse bugünkü davranış aynen sürer.
6. **Geriye uyum.** `chat_message.payload.guidance` eklemeli alandır (migration yok); eski kayıtlarda yoktur
   ve okunur/paylaşılır. Bayrak kapanınca yeni alan yok sayılır, eski yol çalışır.
7. **Çağrı muhasebesi.** Rehber yeni çağrı üretmez. Bu karar kapsamında gölge (shadow) çağrısı kurulmadı;
   ileride kurulursa ayrı amaç (`purpose=shadow`), ayrı günlük tavan, kullanıcı hakkına yansımaz.

## Reddedilenler

- Kategoriye özel hazır rehber metni / sabit soru akışı (kullanıcı kararı: yok).
- Rehber için ayrı üçüncü model çağrısı (gecikme, maliyet, çift ücretlendirme riski).
- Marka/rakam/birim yasaklayan "genel" şerit (powerbank için mAh/W anlatımını imkânsız kılar).
- Model etiketine güvenmek (G→P sızıntısını yakalamaz).

## Sınırlar

- Genel bilginin GERÇEKLİĞİ sunucuda doğrulanamaz; gerçek-model benchmark'ında ve insan doğrulamalı alt
  kümede ayrıca ölçülür.
- Başlık örtüşmesi yalnız bilinen başlıklara karşıdır: ilk turda henüz ürün gösterilmediğinden bu kontrol
  tek başına koruma değildir; asıl koruma "ürünleri görmedin" talimatı ve kimlik/TL/tarih denetimidir.
- Tekrar önleme şimdilik modelin bağlamına bırakıldı; sunucu tarafı tekrar süzgeci sonraki iş.

## Ek 1 (15 Ara): derinlik, doğruluk, hitap ve engellemeyen soru

İlk canlı kabulde (9 sorgu) rehber 9/9 göründü ama dokuzun sekizi yalnızca netleştirme sorusuna gitti ve
rehber 1–2 yüzeysel cümleydi. Bunun üzerine:

1. **Soru zorunlu ve engelleyici değil.** `CHAT_GUIDANCE` kullanıcısında netleştirme motoru "sor" dese de
   arama yapılabiliyor ve modelin sorusu kritik değilse (`importance` < 0,9, seçenekli) tur arama olarak
   sürer; soru `payload.question` + `conversation.pending_question` ile aramanın yanında bekleyen kart
   olarak kalır (`softAsk`, next-step.ts). Görsel, seçenek/atla cevabı, yönlendirici sorusu, seçeneksiz ve
   kritik soru eskisi gibi engelleyicidir. Tercih defteri bu soruyu "soruldu" sayar.
2. **Derinlik modelde.** İstem, teknolojileri karşılaştırma, kavram açıklama, kullanım durumuna göre
   gerekçeli tercih ve ölçüt gerekçelendirmeyi ister; sabit madde/kelime/kategori metni yoktur. Sınırlar
   yalnız tavandır (parça 4, parça başına 1000, toplam 2600 karakter, 2400 çıktı belirteci).
3. **Doğruluk talimatı.** Tek bir nominal değerin sonucu belirlemediğini söylemek, sayısal çıkarımda koşul
   ve yaklaşıklık belirtmek, emin olunmayan rakamı yazmamak. Bu bir ÖNLEMDİR, doğrulama değildir:
   genel bilginin gerçekliği sunucuda doğrulanamaz; benchmark'ta yargıç + insan alt kümesiyle ölçülür.
4. **Hitap tutarlılığı.** İstem yalnız "sen"; sunucu resmi hitaplı ("siz", "-siniz", "-iniz") parçayı
   `formal_address` ile düşürür (biçim tutarlılığı kontrolü; yasak kelime listesi değil).
5. **Ölçüm.** `scripts/chat-guidance-bench.ts`: ayar (model × düşünme) × sorgu, yargıç geçişi (teknik
   doğruluk, muhakeme derinliği, karar katkısı, doğal Türkçe, jenerik oran, gereksiz netleştirme, hitap
   karışımı) ve insan doğrulama paketi. Mantıksal çağrı, fiziksel istek, token ve maliyet (USD; kur verilirse
   TL) ayrı raporlanır. "Genel bilgi bloğu var" tek başına başarı ölçütü değildir.

## Ek 2 (16 Ara): derinlik kök nedeni, Composer rehberi, 0–2 ürün, tekrar önleme

1. **Kök neden (aynı model, kontrollü karşılaştırma; `scripts/chat-depth-diagnostic.ts`).** Şema sınırları
   (maxItems/maxLength), çıktı belirteci (kullanım ≈600 ≪ tavan 2400) ve doğrulayıcı (ham = gösterilen parça
   sayısı) derinliği sınırlamıyor. Etkili olan: rehber niyet çıkarımıyla *aynı çağrıda* ve istemde geride
   olması. Rehber istemi başa alınınca derinlik ≈2×; rehber ayrı görev olunca ≈3–4× (aynı model). Sonuç:
   Director'da rehber istemi başa alındı (`interpreter.ts`); derin rehber asıl olarak Composer çağrısında.
2. **Composer (sonuç sonrası çağrı) artık genel rehber de üretir** (`COMPOSER_GUIDANCE_INSTRUCTIONS`): ürün
   kanıtından ayrı, ürün adı/`pN` yok, `earlier_guidance` tekrarlanmaz. **0 ürün** → yalnız rehber kipi
   (`guide`, `GUIDE_ONLY_INSTRUCTIONS`); **1–2 ürün** → danışmanlık kesilmez (`few_N_tier`). Sonuç yokken de
   arayüz rehberi gösterir. Tur başına ≤2 çağrı sınırı değişmedi.
3. **Hitap.** `formal_address` artık parçayı DÜŞÜRMEZ (yalnız sayılır, `formalAddress`); tutarlılık model
   üretiminde ("sen" talimatı) sağlanır; doğru ve faydalı bilgi hitap yüzünden kaybolmaz.
4. **Tekrar önleme.** `loadEarlierGuidance` konuşmada gösterilmiş rehberi okur; `dropRepeatedGuidance`
   (6 karakter kök Jaccard ≥0,5) tekrarı düşürür.
5. **Yanlış ret düzeltmesi (gerçek-model denetimi).** "Gösterilen ürüne atıf" kontrolü kategori/doğal ikilileri
   ("robot süpürge", "ekran boyutu") yakalayıp geçerli genel rehberi reddediyordu. Artık yalnız ayırt edici
   ortüşme sayılır: model kodu, rakamlı ikili, marka + bitişik sözcük, sorguda olmayan üçlü. Negatif testler:
   belirli ürüne atıf hâlâ düşer.
6. **Ölçüm.** `scripts/chat-composer-bench.ts`: GERÇEK katalog kanıtı (üretimden salt okunur), aynı girdi/sözleşme,
   model × düşünme; rubrik yargıcı + **karşıt denetçi** (koşulsuz sonuç, kanıtsız ürün iddiası, teknik hata,
   yanlış ret); mantıksal çağrı/fiziksel istek/token/maliyet ayrı. Puanlar `ai_preliminary`; insan onayı yoktur
   (`human-review.md`). Üretim modeli DEĞİŞMEDİ.
