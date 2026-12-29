# 0354 — Fotoğraflı turda da araştırılmış cevap

## Karar

- Ürün seçilebilen fotoğraflı arama turu, araştırma açıkken (`CHAT_DIRECTOR` + `CHAT_RESEARCH`) araştırılır.
- Kimlik tanındıysa (`image_identity`, yüksek güven) ürünün benzerleri; tanınmadıysa görünen ürün türünde
  öne çıkan modeller anlatılır. Modelin karşılaştırma ya da kanıt kararı varsa o geçerlidir.
- Araştırmaya görsel gitmez: yalnız modelin çıkardığı ürün metni ve kullanıcının yazdığı koşul, kişisel
  veri süzgecinden geçerek gider. Araştırmanın çağrı, süre ve harcama tavanları aynıdır.
- 0336'nın "doğrudan arama, soru sorma" ve 0348'in "önce metin, sonra kart" düzeni geçerlidir.
- Araştırma kapalı ya da başarısızsa bugünkü katalog listesi gösterilir.

## Gerekçe

Yalnız fotoğraf gönderen kullanıcı ürün adı yazmadığı için amaç "ürün bul" sayılıyor, cevap tek cümle ve
katalog listesinden ibaret kalıyordu. Ürün sahibi açıklamalı, araştırılmış cevap istedi.

## Reddedilen alternatifler

- Yönlendirme talimatıyla modelden "benzer" demesini istemek: ölçümde zorunlu olmayan hamle atlanabiliyor.
- Görseli araştırma modeline vermek: kişisel veri riski, gereksiz maliyet.

## Bilinen sınırlar

- Fotoğraflı cevap artık daha geç tamamlanır ve günlük araştırma tavanından harcar.
- Kartlar metinde anlatılan modellerdir; 0340'ın "tam ürün önce" sırası bu turda görünmeyebilir.
