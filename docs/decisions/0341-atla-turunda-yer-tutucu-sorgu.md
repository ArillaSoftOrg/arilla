# 0341: "Atla" turunda yer tutucu sorgu aranmaz

## Karar

Atlama turunda modelin sorgusu urun tarif etmiyorsa ("genel urunler") sunucu sirasiyla onceki
sorguyu, kullanicinin yazdigi konuyu, atlanan sorunun en agirlikli secenegini kullanir
(`groundSkipQuery`). Ayni koruma, model (ya da yalniz gorselde yedek tur) atlamaya ragmen yeniden soru
sordugunda da gecerlidir: soru yerine arama yapilir. Secenek kullanildiginda mesaj bunu soyler. Kategori ya da marka varsa dokunulmaz.

## Gerekce

Uretimde cok urunlu bir gorselde "Atla" sonrasi model sorguya "genel ürünler" yazdi; arama
basliginda "Urunleri" gecen alakasiz urunleri gosterdi.

## Reddedilen alternatif

Yalniz istem (prompt) duzeltmesi: model davranisi garanti edilemez. Soruyu yeniden sormak: karar
0335 ile celisir.
