# Web ve mobil farkları (karar 0390)

Burada yazmayan bir davranış farkı hatadır. Android ve iOS aynı koddur (`apps/mobile`); iOS cihazda
doğrulanmadı.

## Bilinçli istisnalar

| Özellik | Durum | Gerekçe |
|---|---|---|
| Google internet araması (grounding) sonuçları | Mobilde kapalı | Search Suggestions gösterim şartları için uygunluk doğrulanmadı; `docs/research/mobil-google-grounding.md` |

## Sonraki çalışma (F6): mobilde henüz olmayanlar

| Özellik | Web kaynağı |
|---|---|
| Sonuç sekmeleri (sıralama) | `ResultTabs` |
| Alternatif şeridi | `AlternativesStrip` |
| Sonuç ve açıklama oyu | `ResultFeedback`, `ExplanationFeedback` |
| Sohbet paylaşma | `chat-share-button.tsx` |
| Keşfet bölümlerinin tek derleyicisi | `/kesfet`, `catalog.discover` |
| Fiyatı düşenler | `core/price-drops` |
| Fiyat alarmı kurma (mobilde yalnız listele/sil) | `core/account/alerts.ts` |
| Push bildirimi | hiçbir platformda yok |

## Henüz tek yerde kurulmayan sunumlar

Arama turu (`composeSearchTurn`) ve mesajda neyin gösterileceği (`planAssistantMessage`) ortaktır.
Link sonucu, canlı/ikinci el kartları, araştırma cevabı ve misafir araması aynı çekirdek verisini
okur ama web ve mobilde ayrı dizilir. Bilinen küçük farklar:

- Karşılaştırma takip çipi mobilde yok (ürün seçme paneli web'e özgü).
- Sorulmayan sorunun seçenekleri web'de çip, mobilde tek satır metin.
- Mobilde ürün fotoğrafları her ekranda mat yüzeyle çizilir (`--media-mat` + `multiply`, `ui/media.tsx`); web bunu
  yalnız Trendler'de uygular (karar 0347).
- Renk rolleri web ile aynıdır (karar 0394). Mobile özgü lime eylem: karşılama ekranındaki "Başla".
- Mobil API stok durumunu yalnız var/yok verir: stoğu bilinmeyen teklif web'de öncelikli ve lime
  olabilirken (karar 0130) mobilde "Stokta yok" görünür ve lime olmaz.

## Geri alma

| Bayrak | Etkisi |
|---|---|
| `TURN_WORK=legacy` | Mobilde otomatik Shopping, araştırmayı sunucuda başlatma, link lig kaydı ve cron kurtarma kapanır |
| `MOBILE_COMPOSER=legacy` | Mobilde web ile eşitlenen metin ve sıra kuralları eski haline döner |
| `FEATURE_PLATFORM_OFF=image:ios` | Bir özelliğin arayüzünü tek platformda kapatır (sunucu uçları açık kalır) |

Web'in ortak kurucuya geçişinin bayrağı yoktur; geri alma commit'i geri almaktır.
