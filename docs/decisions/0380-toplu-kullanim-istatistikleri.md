# 0380 — Toplu kullanım istatistikleri silinmeden önce saklanır

## Karar
Günlük temizlik işi (`cleanup-auth`), silme adımlarından önce günlük, aylık ve ilk kayıttan düne kadar birikimli (`total`) sayıları
`report_metric_snapshot` tablosuna yazar. İlk koşu, ham kaydı hâlâ duran geçmiş dönemleri de doldurur.

- Yalnız sayı: hesap kimliği, e-posta, IP ya da metin yok.
- Bir dönem bittikten sonra bir kez yazılır; uygulama rolü güncelleyemez ve silemez.
- Ham kaydı silinmiş olabilecek dönem atlanır. Satır yoksa "ölçülmedi" demektir, sıfır değil.
- Dönem sınırı Europe/Istanbul. `external` / `staff` ayrımı hesaplama anındaki role göredir.
- `merchant_clicks_raw` otomatik trafik içerir; kişi ya da satış sayısı değildir.
- `active_accounts`: o dönemde kaydı olan bir işlem (giriş, sohbet mesajı, ürün görüntüleme,
  mağaza çıkışı) yapan farklı hesap; yalnız siteyi gezen hesap sayılmaz. Aylık değer günlüklerin
  toplamı değildir.
- Farklı hesap sayıları (aktif, sohbet eden, farklı günlerde yeniden sohbet eden) dönemler arasında
  toplanamaz; birikimli satır bu yüzden ayrıca tutulur. 90 günlük kaynakların birikimli değeri, ilk kayıt
  90 günden eskiyince artık yazılmaz.
- Ekim 2026 ayı ilk kayıt gününden (13 Ekim) başlar.

## Gerekçe
Sohbetler ve arama özeti 90 günde silinir; ilk silme yaklaşık 11 Ocak 2027'dedir. Sonradan
geriye dönük hesap yapılamaz.

## Reddedilen alternatif
- Ham kayıtların saklama süresini uzatmak: kişisel veri gereğinden uzun tutulurdu.
- Ayrı bir zamanlayıcı: mevcut günlük iş silmeden önce çalışmayı kendiliğinden sağlar.
