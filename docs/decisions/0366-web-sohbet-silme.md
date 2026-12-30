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

## Görsel türevleri

Görsel sırası (karar 0341) ve link işçisi (karar 0035) `session_id = 'chat:<id>'` ile `image_upload` (hash) ve
`query` embedding'i (vektör) yazar. Bunlar sohbetle birlikte silinir (`chat/derivatives.ts`). Korunanlar:

- başka bir yüklemenin paylaştığı vektör (sahipliği kalan yüklemeye geçer);
- link isteğini yaşayan bir sohbet anıyorsa o görselin satırları (o sohbet de gidince süpürülür);
- katalog (`offer`) vektörleri.

Gece temizliği (`cleanup-auth`) sohbeti kalmamış bütün sohbet türevlerini süpürür: 90 günlük saklama, hesap
silme ve silmeden sonra yazan işçi buradan temizlenir (en geç bir gün). İlk koşuda geçmişte silinmiş
sohbetlerden kalan artıklar da gider.

## Link kuyruğu

`link_resolution_request` satırı kalır. İşçi `conversation` ya da `chat_message` yazmaz; silinmiş sohbete mesaj
eklenmesini yabancı anahtar engeller. Kuyrukta bekleyen istek sohbeti geri getiremez.

## Neler kalır

- `api_usage` ve günlük araştırma harcaması: maliyet kaydı, mesaj metni yok.
- `link_resolution_request`: adres ve oturum kimliğiyle kuyruk kaydı (görsel sinyali düşürülür).

## Reddedilen alternatif

Yumuşak silme: kullanıcıya "geri alınamaz" deyip veriyi tutmak olurdu ve şema değişikliği isterdi.
