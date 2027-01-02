# 0419: Yönetim paneli Design System 2.0 ve operasyon merkezi (Y4-C1)

Durum: öneri (2 Ocak 2027; tasarım onayı bekliyor). 0417'nin sayfa sırasının yerine geçer.

## Karar

- Ortak dil: anlam renkleri `--status-ok|error|warn|unknown` (mevcut belirteçlere takma ad), tonlu durum
  etiketleri, sık tablo ve panel ölçüleri, menü grup simgeleri (satır içi SVG).
- Ortak bileşenler: `StatStrip`/`Stat`, `BarList`, `Meter`, `Block`, `BarChart`.
- Genel bakış: öne çıkan altı gösterge → operasyon merkezi (yapılacaklar, dikkat bulguları, boru hattı) yanında
  eğilim grafikleri → ziyaretçi ve kullanıcı, arama ve sohbet, mağaza yönlendirmeleri, AI maliyeti, katalog.
- Dağılımlar zaten okunan yanıtlardan çizilir (GA4 kanal/cihaz; attribution yüzey/kanal/mağaza). Yeni sorgu,
  tablo, uç ya da sunucu eylemi yoktur. Ölçülmeyen gösterge çizilmez.
- Ölçüm kapsamı bölüm başlığında bir kez yazılır.

## Reddedilenler

- Grafik kitaplığı eklemek: sunucuda SVG/CSS yeterli, istemci betiği ve bağımlılık artmaz.
- Arama, sohbet ve maliyet için günlük eğri: yeni sorgu gerektirir; bu aşamada yapılmaz.
