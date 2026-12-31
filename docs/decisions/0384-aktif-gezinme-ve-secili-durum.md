# 0384 — Aktif gezinme ve seçili durum: yumuşak lime

Durum: **öneri, ürün sahibi onayı bekliyor** (31.12.2026). Kod değişmedi.

## Karar

- Design System 2.0 içinde, eylem renk politikasından (karar 0376) ayrı bir aşama.
- Renk anlamı: dolu lime ana eylem; yumuşak lime aktif gezinme ve seçili öğe; siyah/beyaz ve nötr
  yardımcı işlemler; yeşil tasarruf, fiyat düşüşü ve başarı; kırmızı hata ve yıkıcı işlem.
- Seçili durum kendi belirteçlerini kullanır (`--selected-*`); değerler ve durumlar
  `docs/design.md` "Aktif gezinme ve seçili durum" bölümündedir.
- Kapsam herkese açık web. Panel, native mobil uygulama ve backend dışarıda. Yerleşim, gezinme
  yapısı ve işlev değişmez.

Onaylanırsa karar 0376'daki "seçili durum limona bağlı kalmaz, koyu ve kalın yazı taşır" cümlesinin
yerini alır: zemin yumuşak lime olur, koyu ve kalın yazı şartı sürer.

## Yol haritası

1. PR A (`packages/ui`): belirteçler ve testi; üst gezinme, yan menü, Kütüphane, sıralama, netleştirme.
2. PR B (`apps/web`): hesap menüsü ve görünüm seçimi, Ligim, Trendler, sohbet sekmeleri, Fırsatlar,
   fiyat geçmişi, boyut seçimi.
3. PR C (ayrı onay): Fiyatı Düşenler'de uygulanan filtre işareti (bugün gösterge yok).

## Gerekçe

Seçili durum bugün siyah dolgu, gri zemin, ince çizgi ve lime alt çizgi olarak beş ayrı biçimde
görünüyor. Siyah dolgu ana eylemle yarışıyor; Trendler'in lime alt çizgisi açık temada ~1,3:1.

## Reddedilen

- `--ai-tint`'i kullanmak: yapay zekâ tonu ile seçili durum ayrı anlamlardır.
- Lime çerçeve ya da alt çizgi: açık temada neredeyse görünmez.
