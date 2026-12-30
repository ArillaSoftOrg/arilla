# 0366 — Web'de sohbet silme

**Tarih:** 30 Aralık 2026
**Durum:** Önerildi (PR incelemesinde).

## Karar

- Web, mobilin kullandığı `deleteConversation` (karar 0350) üzerinden siler; ikinci bir silme yolu yoktur.
  `user_id` yalnız oturumdan gelir; başkasının sohbeti ile olmayan sohbet aynı yanıtı alır.
- İki giriş noktası: Kütüphane satırı ve açık sohbet çubuğu. İkisi de aynı onay diyaloğunu açar.
- Açık sohbet silinince ana sayfaya tam yükleme ile dönülür (`location.replace`): silinen sohbet geçmişte
  kalmaz, istemci yoklamaları durur.
- Dar sohbet çubuğunda yer açmak için: 440 px altında "Kütüphane" yazısı yalnız ekran okuyucuya kalır (ok
  görünür); 360 px altında "Yeni arama" gizlenir (marka bağlantısı aynı yere gider). Yalnız silme düğmesi
  çubuktayken (açık sohbet).
- Silme kalıcıdır; geri alma ya da çöp kutusu yoktur.

## Neler silinir

`conversation` satırına (doğrudan ya da dolaylı) bağlı her tablo `ON DELETE CASCADE`dir: mesajlar, sohbet
fotoğrafları (`chat_attachment`, görsel baytları satırdadır), turlar ve ölçüleri, geri bildirimler, araştırma
koşuları, paylaşım bağlantısı. Bir test yeni bir yabancı anahtarın CASCADE dışında kalmasını engeller.
Redis'te canlı arama kayıtlarına (`chatlive:`) ek olarak otomatik dış aramanın sonuç ve kilit kayıtları
(`extauto:p|l|k:`) da artık hemen silinir; önceden en geç 30 dakikalık ömürleriyle gidiyorlardı.

## Neler kalır

- `api_usage` ve günlük araştırma harcaması: maliyet kaydı, mesaj metni yok.
- `link_resolution_request`: sohbetten bağımsız link çözümleme kuyruğu.
- Görsel sırası açıksa (karar 0341, varsayılan kapalı) fotoğraftan üretilen `image_upload` + sorgu vektörü:
  ham görsel içermez (`docs/kvkk.md`, kural 10).

## Reddedilen alternatif

Yumuşak silme: kullanıcıya "geri alınamaz" deyip veriyi tutmak olurdu ve şema değişikliği isterdi.
