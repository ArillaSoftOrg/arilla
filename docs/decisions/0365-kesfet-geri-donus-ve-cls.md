# 0365 — Keşfet: geri dönüşte konum ve yerleşim kayması

**Karar.** `/kesfet` iki sorunu karar 0360'taki (`/trendler`) mekanizmalarla giderir; ortak ürün kartı,
`MasonryGrid`, arama ve Trendler koduna dokunulmaz.

1. **Konum.** `KesfetViewRestore` kaydırma konumunu geçmiş kaydına (`history.state`, `kesfetView`; depolama yok)
   bağlantıya tıklarken, sayfa gizlenirken ve kaydırma durunca yazar. Geri dönüşte konum, ızgaralar ölçüldükten
   (`data-masonry="ready"`) ve yazı tipi yüklendikten sonra geri verilir; kullanıcı girdisine ya da 1,5 sn'ye kadar
   kullanıcıdan gelmeyen kaymalarda yeniden doğrulanır.
2. **CLS (kök neden).** Sunucu akışı görseller yüklenmeden kısadır (≈1,5 bin px; ölçülmüş masonry ≈4 bin px). Geri
   dönüşte tarayıcı konumu kısa sayfada sıkıştırır, altbilgi ekrana girer; ızgara ölçülünce kartlar ve altbilgi
   sıçrar (ölçülen 0,33–1,18). Çözüm: dolu sayfa (`data-kesfet-page`) ve altbilgi, `data-settled` gelene kadar
   `visibility: hidden` (yer tutar, boyanmaz); bekleyen ızgara en az `100svh`. `data-settled`: ızgaralar ölçüldü,
   konum verildi, görünür alan çevresindeki görseller yüklendi (en çok 0,9 sn). JS hiç çalışmazsa CSS 2 sn sonra
   içeriği gösterir. Boş durum bu işareti taşımaz.

## Gerekçe
- Görünmeyen öğenin kayması CLS sayılmaz; yükseklik sabitlemek (karar 0360'ın reddettiği yol) içerik değişken
  olduğundan işe yaramaz.
- `/trendler`'in `TrendViewRestore`'u o sayfanın durumuna (`open`, sekme) bağlıdır; Keşfet'e özel, daha küçük bir
  kopya yazıldı (aynı davranış, ayrı anahtar). Ortaklaştırma ayrı iş.

## Reddedilen
- **`MasonryGrid`'e genel "ölçülene kadar gizle":** ana sayfa ve sohbet de etkilenirdi.
- **Görsel boyutunu şemaya eklemek:** migration, ayrı iş (karar 0216).
- **Altbilgiyi her zaman ilk ekranın dışına itmek (`min-height` tek başına):** geri dönüşteki sıkıştırılmış
  konumda altbilgi yine ekrana girer; ölçümle doğrulandı.

## Bilinen ödünleşim
İlk boyama, hidrasyon + yakın görseller (en çok ~1 sn) kadar gecikir; LCP bu süreye uzayabilir.
