# 0233 — Sohbet tur kaydı, olay günlüğü ve sonuç snapshot'ı

**Tarih:** 1 Aralık 2026
**Durum:** Kabul edildi (kullanıcı onayı: sohbet asistanı planı rev2, F1).
**İlişkili:** 0074 (konuşmalı keşif, tek çağrı), 0076 (ilk tur, `after()`), 0203 (kanıtlı cevap),
0204 (ana sayfada sohbet), 0206 (fallback bütçesi).

## Bağlam

Sohbet turu bugün `conversation.processing_until` kirasıyla `after()` içinde ya da kurtarma isteğinde
koşar (0076). Arama tur içinde değil, sayfa render'ında koşar ve sonucu saklanmaz. F0a ölçümü ve kod
incelemesi (`f0a-olcum-raporu.md`) şunları gösterdi:

- Her `router.refresh()` son arama bloğunu yeniden arar. Varsayılan sekmede, bayrak açıksa ücretli web
  aramasını da yeniden başlatır. Yeni aramalı bir turda önceki bloğun araması bir kez boşa koşar.
- Geçmiş tur her render'da güncel katalogla yeniden hesaplanır, sessizce değişebilir.
- Tur kesilirse (süreç yeniden başlarsa) hangi adımda kaldığı bilinmez. Kurtarma Gemini'yi baştan çağırır.
- Yapılandırılmış etkileşimler (filtre çipi, sıralama) Türkçe metne çevrilip modele gider.

## Karar

Bayrak `CHAT_TURN_V3` arkasında (varsayılan kapalı), üç yalnız-ekleme tablosu (migration 0128):

1. **`chat_turn`**: kullanıcı mesajı başına bir tur.
   - Durum makinesi: `received → routed → interpreting → searching → results_ready → composing → done`.
     Terminal durumlar: `done | failed | cancelled | superseded`.
   - Kira: `lease_owner`, `lease_epoch`, `lease_until`. Devralma `lease_epoch + 1` yapar.
   - **Fencing:** turun her yazımı `lease_epoch = $mine` koşulludur. Bu yazımlar: tur satırı, olay,
     snapshot, asistan mesajı ve konuşma niyeti. 0 satır dönen yazım, kirayı kaybetmiş worker'ı
     durdurur.
   - **Checkpoint:** `intent` (model ya da deterministik yorum), `intent_usage_id`.
     - Gemini'den önce aynı işlemde `attempt` ve `model_calls` artırılır.
     - Yanıt geldiğinde checkpoint, `api_usage` ve olay **tek işlemde** yazılır.
     - Checkpoint'ten sonra devralan worker Gemini'yi tekrar çağırmaz. Checkpoint'ten önceki çökmede
       en fazla bir tekrar olur; `model_calls` tavanı (2) aşılırsa deterministik geri düşüş uygulanır.
2. **`chat_turn_event`**: `(turn_id, event_seq)` append-only bildirim günlüğü.
   - `event_seq`, tur satırındaki `last_event_seq + 1` ile aynı işlemde atanır: monoton ve boşluksuz.
   - Olay doğruluk kaynağı değildir. İstemci olay kaçırsa da durumu tablolardan kurabilir.
   - Terminal turun olayları 7 gün sonra silinir.
3. **`chat_turn_result`**: `(turn_id, view_key)` başına doğrulanmış sonuç snapshot'ı.
   - **Talep:** arama başlamadan önce satır `state='computing'` ve `computed_by_epoch` ile talep edilir
     (`INSERT … ON CONFLICT DO NOTHING RETURNING`). Talep edemeyen arama yapmaz, hazır olanı okur.
   - **Tamamlama:** `UPDATE … WHERE state='computing' AND computed_by_epoch = $mine` ile yazılır.
     Unique kısıt tek başına yeterli değildir; talep satırı aramadan önce yazılır.
   - **Bayat talep:** kirası dolmuş bir `computing` satırı devralan worker tarafından yeni epoch ile
     yeniden talep edilir.
   - **Tur bittikten sonraki görünümler** (başka sekme, sonraki sayfa): tur kirası artık alınamaz.
     Talep, rastgele bir belirteç (`computed_by_epoch`) ve `claimed_at` ile yapılır. Başka bir
     isteğin `computing` talebi yalnızca süresi dolunca (`claimed_at` + süre) devralınır; o zamana
     kadar ikinci istek arama yapmaz, iskelet gösterir.
   - Kayıtlar ürün kimliği, teklif kimliği, gösterilen fiyat (kuruş) ve sırayla tutulur. Sürüm
     damgaları da saklanır: sorgu, niyet, çözücü/sözlük, arama stratejisi.
   - Snapshot konuşma ömrünce saklanır. Render yalnızca `ready` okur, aramayı **kendisi koşmaz**.
     "Güncel sonuçlar" açık bir aksiyondur.

Model çağrısı sayısı değişmez: tur başına en fazla bir Gemini çağrısı (0074) ve bir tekrar kuralı
`api_usage`'da görünür. İkinci çağrı (grounded analiz) bu karara dahil değildir; ayrı ADR ister.

## Sonuçlar

- Bayrak kapalıyken davranış aynıdır: tablolar boş kalır.
- Bayrak tur başında okunur ve `chat_turn` satırına bağlanır. Aynı tur iki yoldan işlenmez.
- Kişisel veri: tablolar mesaj metni taşımaz. `intent` kullanıcının niyet alanlarıdır (zaten
  `conversation.current_search_intent`'te). Konuşmayla birlikte silinir (CASCADE).
- `price_point` değişmez (kural 4). Snapshot türetilmiş gösterim verisidir.

## Reddedilen

- **Yalnız `after()` + mevcut kira:** süreç yeniden başlarsa ilerleme kaybolur, Gemini baştan çağrılır.
- **Ayrı worker konteyneri + iş kuyruğu (`SKIP LOCKED`):** daha dayanıklıdır ama yeni servis ister.
  Kurtarma süpürücüsü yetersiz kalırsa sonraki adımdır.
- **Snapshot'ı yalnız unique kısıtla korumak:** iki worker aynı aramayı birlikte koşar; maliyet ikiye
  katlanır, son yazan kazanır.
- **Olay günlüğünü doğruluk kaynağı yapmak:** olay silme (saklama) ve kaçırılan olay durumu bozardı.
