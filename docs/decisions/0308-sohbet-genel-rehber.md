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
