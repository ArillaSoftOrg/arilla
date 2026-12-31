# 0388 — Arayüz fontu alt kümeleri ve görsel boyut seçimi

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

**Görseller.**

- Trend küçük resimleri (36/44 px) büyütülmüş varyant yerine küçültülmüş aday ister: Hepsiburada
  110/165 px, Trendyol `mnresize` 128/192 px.
- Keşfet `sizes` değeri masonry'nin gerçek sütun genişliğidir.
- `/trendler` iki koleksiyonlu düzende `sizes` kırpmayı hesaba katar ve en büyük aday 960w'dir.

## Sonucu

- Keşfet'in akıllı kırpması ekranda seçilen dosyayı analiz eder. Aday değişince eşiğe yakın birkaç
  kartın çerçevesi değişebilir. Bu davranış önceden de ekran yoğunluğuna göre vardı.
- İki koleksiyonlu düzende DPR 2 masaüstü kapakları hâlâ büyütülür (960 px → yaklaşık 1546 cihaz px).

## Reddedilen

- Tam boyut (1536w) kapağı DPR 2 masaüstüne vermek: netlik artar, ilk ekrana birkaç yüz KB ekler.
- Kırpma analizi için ayrı, sabit bir dosya indirmek: kazanılan baytın bir kısmını geri harcar.
- `next/font`: tek aileye `unicode-range` ile bölünmüş iki dosya vermeyi desteklemiyor.
