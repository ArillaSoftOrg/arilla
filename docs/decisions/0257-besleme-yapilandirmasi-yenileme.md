# 0257 — Toplama beslemesinin yapılandırması koddan yenilenir

**Tarih:** 7 Aralık 2026 · **Durum:** kabul edildi (kullanıcı isteği). **İlişkili:** 0232, 0118.

## Bağlam
Deneme koşusu #24'te ürün sayfasından 10/10 özellik tablosu okundu ve `catalog_intake_record.attributes`
doldu, ama `offer.attributes_raw.specs` 0/10 kaldı. Üretimdeki `feed_source` kaydı (Trendyol) 0232'den önce
oluşmuştu ve `keep_object_params` içermiyordu; `ensure_feed` kaydı yalnız ilk oluşturmada yazıyordu.

## Karar
`ensure_feed` her çağrıda kodun yapılandırmasını kayıtlı yapılandırmanın ÜSTÜNE birleştirir
(`config || kod`): kodun anahtarları kazanır, elle eklenen başka anahtarlar korunur. Değişim yoksa satır
yazılmaz (WAL yok). Tüm toplama kaynakları (HB, Trendyol, n11, PttAVM, Pazarama...) için geçerlidir.

## Etki ve risk
Yeni anahtar yalnız sonraki koşulardaki kayıtları etkiler; zaten aktarılmış kayıtlar yeniden gönderilmez
(özellikler için ürünlerin yeniden toplanması gerekir). Kodun bir anahtarını elle değiştirmiş biri
varsa üzerine yazılır.

## Reddedilen
Üretim veritabanında elle `UPDATE feed_source`: denetimsiz ve tekrarlanamaz.
