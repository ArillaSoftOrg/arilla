# 0321 - Erken erişim sayfasının kaldırılması (lansman)

## Karar

Ürün herkese açıldı. Erken erişim landing'i (`coming-soon-*`), `/erken-erisim`
sayfası ve eylemi, ilerleme çubuğu ve erken erişim metinleri koddan kaldırıldı.
`isProductOpen()` ve `canAccessProduct()` kalıcı olarak `true` döner;
`PRODUCT_ACCESS` bayrağı artık okunmaz. `/erken-erisim` kalıcı olarak `/`'e
yönlenir (next.config). Anket atlama/bitiş yönlendirmeleri `/`'e döner.

## Kalanlar (ayrı iş, geriye uyumluluk kuralı 14)

- `early_access` ve `early_access_counter` tabloları, `/yonetim/erken-erisim`
  yönetim sayfası ve `packages/core` içindeki erken erişim yazıcıları duruyor:
  mevcut kayıtlar silinmez, tablo silme ayrı migration kararıdır.
- Kapıya bağlı ölü dallar (`proxy.ts`, `robots.ts`, `dal.ts`, sohbet eylemleri)
  etkisizdir; temizlik ayrı küçük PR'lardır.

## Gerekçe

Lansman yapıldı; kapalı dal artık erişilemez kod ve her ürün sayfasında
yanlış bayrak ayarıyla siteyi kapatma riskidir (fail-closed varsayılan).

## Reddedilen

- Bayrağı koruyup yalnızca landing'i silmek: bayrak yanlışlıkla kapanırsa
  boş/hatalı sayfa verirdi.
- Tabloları aynı PR'da silmek: kural 14 (tek adımda silme yasak).
