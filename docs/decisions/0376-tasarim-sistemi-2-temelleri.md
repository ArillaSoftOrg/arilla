# 0376 — Design System 2.0 temelleri: rol belirteçleri ve renk anlamı

## Karar

- Renk anlamı: siyah (koyu temada beyaz) kullanıcının birincil eylemi; marka limonu ManiCepte'nin
  yaptığı iş (yapay zekâ) ve seçili durumun ek işareti; `--save` yalnızca gerçek tasarruf.
- Limon zemin olarak ve üstünde `--on-brand` ile kullanılır. Açık temada metin ya da tek başına
  çizgi değildir (beyaz üzerinde ~1.3:1); seçili durum limona bağlı kalmaz, koyu ve kalın yazı
  taşır.
- Rol adları `packages/ui/src/semantic.css` içinde, mevcut belirteçlere takma addır. Hiçbir
  belirteç silinmez, değeri değişmez. Dosyayı yalnızca web yükler.
- Geçiş aşamalıdır. Bu karar tek başına hiçbir ekranı değiştirmez; bileşen ve sayfalar ayrı
  işlerde taşınır. Taşınana kadar `Button variant="primary"` yeşil kalır. Yönetim panelinin
  görünümü bu geçişe dahil değildir (karar 0084).

## Gerekçe

Birincil eylem sayfadan sayfaya siyah, yeşil ya da limon görünüyordu; yeşil hem tasarruf hem onay
anlamı taşıyordu; limonun herkese açık arayüzde yazılı bir rolü yoktu.

## Reddedilen

- Mevcut belirteçleri yeniden adlandırmak ya da değerlerini değiştirmek: web, yönetim ve mobil
  aynı anda etkilenir.
- Rol adlarını `tokens.css` içine yazmak: mobil renkleri o dosyadan üretilir, üretilen dosya da
  değişirdi.
- Yeni stil ya da tema kütüphanesi: CSS değişkenleri yeterli.

## Güncelleme: public birincil düğmeler

Giriş, kayıt, şifre, doğrulama ve telefon formları, ürün linki araması, fiyat alarmı onayı ve
abonelik iptali `variant="accent"` kullanır. `Button` bileşeni ve belirteçler değişmedi.
`/mobil/giris` ve yönetim paneli bu geçişin dışında; `--save` zeminli `primary` orada kalır.
