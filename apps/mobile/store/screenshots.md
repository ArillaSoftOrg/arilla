# Ekran görüntüsü çekim planı

Demo hesapla, açık temada, gerçek veriyle çekilir. Mağaza logosu, marka görseli ve kişisel veri
görünen kareler kullanılmaz (kullanım izni olmayan ürün görseli de dahil).

| Sıra | Ekran | Gösterdiği |
| --- | --- | --- |
| 1 | Ana ekran | Yazma alanı ve kısa yönlendirme |
| 2 | Sohbet sonucu | Soru, yanıt ve ürün kartları |
| 3 | Fotoğrafla arama | Eklenen fotoğraf ve benzer ürünler |
| 4 | Karşılaştırma | Mağaza ve fiyat tablosu |
| 5 | Ürün sayfası | Teklifler ve "Mağazaya git" |
| 6 | Kütüphane | Kaydedilen ürünler |

## Ölçüler
- Play: telefon en az 2 (en çok 8), 1080×1920 ve üzeri; özellik görseli 1024×500; ikon 512×512.
- App Store: 6,9" iPhone (1320×2868 ya da 1290×2796); iPad desteği açık kalırsa 13" iPad da gerekir.
- Android kareleri emülatörden `adb exec-out screencap -p > ad.png` ile alınabilir; iOS kareleri
  Mac'te simülatörden (`xcrun simctl io booted screenshot ad.png`).
