# Web ve mobil farkları (karar 0386)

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

## Kapanacak farklar (F1–F3'te)

Otomatik Shopping, link sonucunun lig kaydı, bütçeyle kesilen arama mesajı, boş sonuçta danışman
rehberi, karşılaştırma ortağı notu, araştırmanın sunucuda başlaması, arama "tekrar dene".
