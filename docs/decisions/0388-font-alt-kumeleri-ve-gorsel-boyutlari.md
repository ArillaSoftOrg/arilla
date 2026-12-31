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
- Keşfet'in akıllı kırpması ve doğal oran, ekranda seçilen adaydan değil **sabit küçük dosyadan**
  okunur (Hepsiburada 120 px, AliExpress 220 px; varyantsız kaynakta ekrandaki dosya zaten tektir).

**Neden.** Analiz görseli 96 px'lik tuvale indirir; büyük dosyada örnekleme pikselleri atlar, ürün
sınırı kayar ve eşiğe yakın kartta kırpma kararı döner. Canlıdan alınan 128 görselde 450w ile 1000w
dosyaları 21 kartta 1 px'ten fazla (en çok 152 px) farklı yükseklik veriyordu; kart çerçevesi `sizes`
ve DPR'ye bağlıydı.

## Sonucu

- Aynı ürünün kart çerçevesi aynı genişlikte her DPR'de aynıdır. Seçilen 120 px dosya, önceki 1440 px
  DPR 1 (450w) sonucunu 128 görselin 124'ünde verir. Önceden 680w/1000w analiz edilen ekranlarda eşiğe
  yakın birkaç kartın çerçevesi bir kez değişir.
- Ekrandaki dosya 120 px değilse kart başına bir küçük istek daha yapılır (yaklaşık 4 KB).
- `localStorage` kayıtları artık sabit dosya adresiyle anahtarlanır; eski kayıtlar kullanılmaz.

## Reddedilen

- `/trendler` iki kartlı düzende daha büyük kapak: netlik artıyor ama kısıtlı ağda LCP iki katını
  aşıyor; ayrı kayıtta izleniyor.
- Analiz için 450w dosyası: önceki DPR 1 sonucunu birebir verir ama kart başına yaklaşık 25 KB ekler.
- Kart oranlarını sunucuda hesaplayıp saklamak: şema ve toplama işi gerektirir.
- `next/font`: tek aileye `unicode-range` ile bölünmüş iki dosya vermeyi desteklemiyor.
