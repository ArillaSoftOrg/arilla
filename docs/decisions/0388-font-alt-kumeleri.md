# 0388 — Arayüz fontu alt kümeleri

**Tarih:** 2026-12-31 · **Durum:** kabul edildi · 0009'u günceller

## Karar

**Font.** Arayüz fontu IBM Plex Sans Variable'dan türetilir ve depodan servis edilir:

- Genişlik ekseni yok, ağırlık 400–700 (arayüz yalnız bunları kullanır).
- İki alt küme: `core` (Latin-1, Türkçe harfler, birleştirici işaretler, noktalama, ₺ €, oklar) her
  sayfada preload edilir; `ext` yalnız sayfada o karakterlerden biri geçerse iner.
- Adı **ManiCepte Sans**. OFL'de "Plex" ayrılmış font adıdır; alt küme almak değiştirilmiş sürüm üretir.
  Telif ve lisans kayıtları dosyada ve `public/fonts/LICENSE.txt` içinde kalır.
- Glif adları korunur: atılınca macOS DPR 1 metni kaynaktan farklı çiziyordu.
- Dosya adı sürümlüdür (`-v1-`) ve `immutable` önbelleklenir. İçerik değişirse sürüm artırılır.
- Üretim: `scripts/build-fonts.py` (elle çalışır; derlemeye ya da bağımlılıklara eklenmez).

## Ayrı çalışmalar

- Ana sayfa trend küçük resimleri (#786, `perf/trend-thumbnail-sizes`).
- Keşfet `sizes` ve akıllı kırpma (`perf/kesfet-image-sizes`); `/trendler` kapak netliği (#767).
- Kısıtlı ağda ana sayfa kaydırma CLS'i ve Keşfet mobil LCP gerilemesi teknik borçtur (#787).
  Ölçümler font ve küçük resim birlikteyken alındı; font tek başına ölçülmedi.

## Reddedilen

- `next/font`: tek aileye `unicode-range` ile bölünmüş iki dosya vermeyi desteklemiyor.
