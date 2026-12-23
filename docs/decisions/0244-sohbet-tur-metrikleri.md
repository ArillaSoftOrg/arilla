# 0244 — Sohbet tur metrikleri ve model çağrısı süresi

**Tarih:** 5 Aralık 2026
**Durum:** Kabul edildi (sohbet asistanı planı rev3, B / 0b).
**İlişkili:** 0233 (tur kaydı), 0236 (baş isim havuzu), 0234 (çağrı bütçesi), 0085/0082 (AI operasyonları).

## Bağlam

Planın kabul ölçütleri (ilk ürün süresi, çağrı/tur, token/tur, p50/p95/p99) prod'da ölçülemiyordu.
Gecikme yalnızca `CHAT_TIMING_LOG` satırlarında görünüyordu ve kalıcı değildi; `api_usage` süre tutmuyordu.
Yönetim sayfası bu kalemleri "ölçülmüyor" olarak gösteriyordu.

## Karar

- **`chat_turn_metric`** (migration 0134). Satır türleri:
  - `turn`: model turu. Aşama süreleri mevcut `createChatTimer`'dan gelir (`gemini`, `persist`, `total`…);
    ayrıca model çağrısı sayısı ve giriş/çıkış token'ı.
  - `action`: modelsiz aksiyon (`total`).
  - `view`: snapshot araması (`search`, ilk sonuca kadar geçen süre).
- **`api_usage.latency_ms`:** Gemini istemcisi her HTTP denemesinin süresini bildirir.
- **Veri:** yalnızca sayı; metin, sorgu ve kimlik yok. Satırlar konuşmayla birlikte silinir; ayrıca
  90 günlük temizlik (`purgeExpiredConversations`) eski satırları siler.
- **Yazım hatası** kullanıcı yanıtını etkilemez.
- **Yönetim:** `/yonetim/ai` kartı tür ve rota bazında p50/p95/p99, model turu aşama kırılımı,
  çağrı/tur, token/tur ve model çağrısı HTTP süresini gösterir (`getChatLatencyOverview`).

## Reddedilen

- **Yalnız günlük satırı:** kalıcı değil, yüzdelik hesaplanamıyor.
- **Dış telemetri servisi:** yeni bağımlılık; tek kullanıcılı dönemde gereksiz.
