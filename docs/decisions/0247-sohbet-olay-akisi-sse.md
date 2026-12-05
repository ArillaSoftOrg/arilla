# 0247 — Sohbet turu olay akışı (SSE)

**Tarih:** 5 Aralık 2026
**Durum:** Kabul edildi (sohbet asistanı planı rev3, F / F5). Bayrak `CHAT_SSE`, varsayılan kapalı.
**İlişkili:** 0233 (tur kaydı ve olay günlüğü), 0244 (metrikler), 0234 (analiz).

## Karar

- **Uç:** `GET /api/sohbet/<id>/olaylar?seq=<kullanıcı mesajı sırası>` (`text/event-stream`).
  - Yalnızca sahibine açık.
  - Tur satırı `after()` ile biraz sonra oluşabildiği için en çok 10 sn beklenir.
  - Olaylar `chat_turn_event`'ten kısa, indeksli okumayla (400 ms aralık) gönderilir. Veritabanı
    bağlantısı tutulmaz; `LISTEN/NOTIFY` kullanılmaz.
  - 15 sn'de bir heartbeat; `done` olayında ya da 60 sn sonra kapanır.
  - `Last-Event-ID` ile kaldığı yerden sürer.
- **Yük:** yalnızca olay türü ve beyaz listedeki kısa alanlar (`stage`, `outcome` gibi). Mesaj metni,
  sorgu ya da kimlik gönderilmez.
- **Sınır:** kullanıcı başına en çok 2 açık akış (süreç içi sayaç). Fazlası 429 alır ve istemci
  yoklamaya düşer.
- **İstemci:** `streamTurn`, `done` olayında tek bir durum sorgusu yapıp sayfayı yeniler. Akış
  açılamaz, koparsa ya da süre dolarsa mevcut yoklama (700 ms) aynen çalışır. "interpreted" aşamasında
  bekleme satırı "Sonuçları getiriyorum…" olur.
- **Caddy:** akış yolu sıkıştırılmaz (`encode` eşleyicisi dışında) ve `flush_interval -1` ile anında
  iletilir. Yanıt başlığı `Cache-Control: no-cache, no-transform` (Next sıkıştırması da atlanır).

## Ölçüm notu

Bugün tur yalnızca "interpreted" ve "done" olaylarını yazıyor; akışın kazancı, tur bitişinin yoklama
aralığı beklenmeden görülmesi (ortalama ~350 ms) ve aşama etiketi. Daha fazla aşama (arama, analiz)
yazıldıkça aynı uç onları da taşır.

## Ek (6 Aralık 2026): tur içi ön arama

`CHAT_SSE=on` ve internet araması **kapalıyken** arama turu, kapanmadan önce varsayılan sekmenin
snapshot'ını hesaplar. Olay sırası: `stage:interpreted → stage:searching → results{count} → done`.
Bekleme satırı arama boyunca "Sonuçları getiriyorum…" kalır; sayfa açıldığında sonuçlar hazırdır.

İnternet araması açıkken ön arama yapılmaz, çünkü web internet aramasını yalnızca snapshot'ı kendisi
hesapladığında başlatır; ön hesap ücretli aramayı bastırırdı.

## Reddedilen

- **WebSocket:** çift yönlü kanal gereksiz; SSE yeniden bağlanmayı ve `Last-Event-ID`'yi kendisi verir.
- **`LISTEN/NOTIFY`:** akış başına bağlantı tutar; tek kullanıcılı dönemde yoklama yeterli.
