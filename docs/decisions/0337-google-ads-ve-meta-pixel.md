# 0337 — Google Ads ve Meta Pixel

**Tarih:** 27 Aralık 2026 · **Durum:** kabul edildi (ürün sahibi)

## Karar

`GOOGLE_ADS_ID` ve `META_PIXEL_ID` tanımlıysa Google Ads etiketi ve Meta Pixel, yalnızca
pazarlama çerez rızasıyla yüklenir. Consent Mode reklam sinyalleri bu rızaya bağlanır
(0219'daki "kalıcı denied" kuralı kalkar). Ölçülen dönüşüm yalnızca `/git/…` mağaza çıkışıdır.
`CONSENT_VERSION` 3 oldu: eski tercihler yok sayılır, izinler yeniden verilmelidir.

Meta betiği adresi kendisi okuduğu için yalnızca serbest metinsiz adreste çalışır; arama ve sohbet
adresindeki mağaza çıkışı parametresiz görsel isteğiyle bildirilir (atıf gücü daha düşük).

## Gerekçe

Reklam harcamasının mağaza çıkışına dönüşümü ölçülmeden kampanya yönetilemez.

## Reddedilen alternatif

Etiketleri GTM panelinde kurmak: Meta için CSP ve rıza yine kod ister; adres arındırması panelde
denetlenemez ve depoda görünmez.

## Risk

Çerez bandı yok (0330): izin veren az olur, ölçüm eksik kalır. Yurt dışı aktarım ve aydınlatma metni
hukukçu onayından geçmedi.

## Kurulum (28 Aralık 2026)

Meta veri seti `ManiCepte` (piksel `29338992949129312`, reklam hesabı "ArillaSoft Reklam") oluşturuldu.
Panelde otomatik gelişmiş eşleştirme ve otomatik olaylar kapalıdır; Dönüşümler API'si bağlanmadı.
