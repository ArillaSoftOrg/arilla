# 0384 — Aktif gezinme ve seçili durum: lime tonlu standart

Ürün sahibi onayı: 31.12.2026. Koyu tema rengi onay sırasında revize edildi.

## Karar

- Renk anlamı: dolu lime ana eylem; lime tonlu seçili zemin aktif gezinme ve seçili öğe; siyah/beyaz
  ve nötr yardımcı işlemler; yeşil tasarruf, fiyat düşüşü ve başarı; kırmızı hata ve yıkıcı işlem.
- Açık tema: zemin `#EBFCC5`, yazı `#101010`. Koyu tema: zemin `#252F19`, yazı `#B5F522`.
- Belirteçler, durumlar ve etiket kuralı `docs/design.md` "Aktif gezinme ve seçili durum".
- Kapsam herkese açık web. Panel, native mobil uygulama ve backend dışarıda. Yerleşim, gezinme
  yapısı ve işlev değişmez.

Karar 0376'daki "seçili durum limona bağlı kalmaz, koyu ve kalın yazı taşır" cümlesinin yerini alır.

## Yol haritası

1. Belirteçler, ortak bileşenler ve web ekranları: tek PR, iki adım.
2. Fiyatı Düşenler'de uygulanan filtre göstergesi: **tamamlandı** (PR #757, 31.12.2026). Yalnız
   uygulanmış ve varsayılan dışı değerler işaretlenir; taslak değer nötr kalır; "Uygula" siyah/beyaz.
3. Yükleniyor, boş ve hata durumları (PR 5): **tamamlandı** (PR #771, 31.12.2026, karar 0393).
4. Onay pencereleri (PR 8): **tamamlandı** (PR #775, 01.01.2027, karar 0395).
5. Açılır menüler, 1. aşama (Kütüphane paneli, paylaşım kartı): **tamamlandı** (PR #779, 01.01.2027, karar 0397). 320 px'te sohbet silme sonrası ara sıra taşma: issue #782.
6. Açılır menüler, 2. aşama (ürün işlemleri penceresi): tamamlandı (PR #788; karar 0397). Aynı PR ürün
   kartlarındaki 42 px dokunma alanını 44 px'e çıkardı.
7. Fiyat ve başarı rolleri (PR 6): tamamlandı (karar 0376, 31.12.2026 güncellemesi).
8. Sabit yazı boyutu ve köşe değerleri (PR 7): mevcut belirtece birebir ya da en fazla 2 px köşe
   farkıyla uyanlar taşındı; ölçekte karşılığı olmayanlar `docs/design.md`'de listelidir.
9. Büyük tarayıcı yazısı, 16/20/24 px (PR 11): tamamlandı (PR #801, 01.01.2027). Bilinen ve kabul edilen
   kalanlar: 320 px ve 24 px'te girişli üst barda avatar ikinci satıra iner, arama/kategori kartlarında "TL"
   alt satıra geçer.
10. `/trendler`, 320 px ve 24 px'te 52 px yatay kayma (neden: "Tüm koleksiyonlar" başlığındaki `nowrap`):
    PR #809, onay bekliyor.
11. Yönetim paneli: salt okunur denetim yapıldı (01.01.2027). Y1 erişilebilirlik: PR #813, onay bekliyor.
    Y2 tutarlılık ve renk, Y3 ortak bileşenler, Y4 yoğun sayfa düzeni: başlanmadı. Y1 sonrası açık:
    dokunmatikte tablo bağlantıları 33 px; `admin-responsive` uçtan uca testinde 6 başarısızlık `main`'de de
    var (iki 404 sayfası ve `/yonetim/raporlar` sayfa listesinde yok).

Design System 2.0 henüz tamamlanmadı.

### Yönetim paneli renk kararı (01.01.2027, Y2'de uygulanacak)

Panel ManiCepte'nin mevcut tasarım dilini kullanır: birincil düğmeler temaya uygun siyah/beyaz (`--accent`),
marka ve seçim vurguları lime, başarı durumları yeşil (`--save`). Bugün panelde birincil düğme yeşildir.

## Gerekçe

Seçili durum siyah dolgu, gri zemin, ince çizgi ve lime alt çizgi olarak farklı biçimlerde
görünüyordu. Siyah dolgu ana eylemle yarışıyordu; Trendler'in lime alt çizgisi açık temada ~1,3:1 idi.

## Reddedilen

- Koyu temada `#495C28` zeytin zemin (ilk öneri): ürün sahibi daha derin zemin ve lime yazı istedi.
- `--ai-tint`: yapay zekâ tonu ile seçili durum ayrı anlamlardır.
- Belirteçleri `tokens.css`'e yazmak: mobil renkleri o dosyadan üretilir.
