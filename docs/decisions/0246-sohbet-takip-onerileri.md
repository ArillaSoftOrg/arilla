# 0246 — Sohbette deterministik takip önerileri

**Tarih:** 5 Aralık 2026
**Durum:** Kabul edildi (sohbet asistanı planı rev3, D / F3).
**İlişkili:** 0233 (yapılandırılmış aksiyon), 0200–0202 (özet, değerlendirme, benzerler), 0244 (metrikler).

## Karar

- **`buildFollowUps`** (`chat/follow-ups.ts`): saf; model, veritabanı ve ağ yok. En fazla dört öneri,
  sıra: gevşetme > bütçe > daha uygun fiyatlılar > karşılaştırma.
  - **Bütçe:** gösterilen kartların gerçek fiyatlarının medyanı iki anlamlı basamağa yuvarlanır.
    Altında en az 3 ürün yoksa, eşik bütün ürünleri kapsıyorsa ya da niyetin alt sınırının
    altındaysa önerilmez.
  - **Daha uygun fiyatlılar:** sıralama zaten "cheapest" değilse.
  - **Karşılaştırma:** ilk üç ürün; istemci mevcut karşılaştırma panelini açar.
  - **Gevşetme:** sonuç 3'ten azsa en dar filtre kaldırılır (fiyat > renk > beden > marka).
- **Aynı sözleşme:** her öneri mevcut `ChatAction`'dır. Sunucu `parseChatAction` + `validateAction`
  ile yeniden doğrular: bayat tur, snapshot dışı ürün ve olmayan filtre reddedilir. Tıklama modele
  gitmez, `api_usage` değişmez.
- **Görünürlük:** yalnızca güncel tur, varsayılan sekme ve `CHAT_FOLLOWUPS=on` (varsayılan kapalı).
- **Analitik:** `chat_action_click` (`interaction_type` = aksiyon türü), `docs/events.md`.

## Bloklar hakkında

Planın F3 maddesindeki yanıt bloklarının çoğu zaten var: özet satırı (0200), modelsiz değerlendirme
(0201), benzerler şeridi (0202), karşılaştırma paneli ve gevşetme notları. Ayrı bir `ResponseBlock`
katmanı bu PR'da eklenmedi; model analizi (F4, karar 0234) blok olarak oraya bağlanacak.

## Açık

- **Facet daraltma** (`add_attribute`, yumuşak eşleşme): yeni aksiyon türü ve facet profiline karşı
  değer doğrulaması ister; ayrı iş.

## Reddedilen

- **Önerileri model üretsin:** ek çağrı ve uydurma fiyat riski; veriler zaten elde.

## Güncelleme (30 Aralık 2026)

PR #622 (13 Aralık 2026) her zaman görünen "İlk N ürünü karşılaştır" takip önerisini ve öneri listesinin
başlığını ("Keşfetmeye devam etmek ister misin?") kaldırdı; `docs/copy.md` o PR'da güncellendi. Bu kayıt
karar belgesini koda uydurur, yeni bir davranış getirmez.

- Geçerli öneri sırası: gevşetme > bütçe > facet daraltma (0252) > daha uygun fiyatlılar. En fazla dört.
- Karşılaştırma takip önerisi **değildir**; ürün panelindeki karşılaştırma seçimi ve karşılaştırma bloğu üzerinden açılır.
- Yukarıdaki "Karar" bölümündeki karşılaştırma maddesi geçersizdir.
