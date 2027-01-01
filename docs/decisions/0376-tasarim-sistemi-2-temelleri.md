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

## Güncelleme: eylem renk politikası (31.12.2026)

Yalnız siyah/beyaz birincil eylemlerle arayüz fazla tek renkli kaldı. Marka limonu artık yapay
zekâya ek olarak belirli alışveriş ve hesap eylemlerinde de kullanılır. Yukarıdaki "birincil eylem
siyah/beyaz" kuralının yerini şu dağılım alır (tablo: `docs/design.md` "Eylem renkleri"):

- Dolu lime, siyah metin: üst bardaki, mobil menüdeki ve formdaki "Giriş yap", "Hesap oluştur", ürün detayında
  mağazaya yönlendirme, arama ve sohbet gönder. Düğmelerde `Button variant="brand"`, bağlantılarda
  `--brand-action-*`.
- Siyah/beyaz: işlevsel onaylar (şifre, doğrulama, kod gönderme, "Kur").
- Nötr: sağlayıcı giriş seçenekleri, Kaydet, Paylaş, Vazgeç, "Fiyat alarmı kur", mağaza listesi.
- Yeşil: tasarruf, fiyat düşüşü, başarılı işlem. Başarı ekranlarının bugün yeşil olmayanları ve
  sohbetteki "kaydedildi" durumu ayrı aşamada taşınır.
- PR 6 ile taşındı (tablo `docs/design.md` "Başarı ve tasarruf rengi"). Fiyat artışı nötrdür; kırmızı hata
  ve silme içindir. Reddedilen: başarılı durumda düğmeyi yeşile boyamak (dördüncü düğme rengi olurdu).

Sohbet gönder düğmesi (planda ayrı bir aşamaydı) bu işte taşındı; yeniden yapılmaz.

Reddedilen: lime çerçeveli ikincil düğme (açık temada ~1.3:1, neredeyse görünmüyor); `accent`
varyantını topluca limona çevirmek (işlevsel onaylar da değişirdi).

`/mobil/giris`, yönetim paneli ve mobil uygulama bu geçişin dışındadır.

Yüklenen `brand` düğmesi koyu lime tonunda tam opak kalır (etiket ~11:1; yarı saydam hâlde
açık temada ~3:1 idi). Kural yalnız bu varyanta aittir.
