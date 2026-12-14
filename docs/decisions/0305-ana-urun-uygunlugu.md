# 0305 — Ana ürün sorgusunda çelişen başlıklar listeyi doldurmaz

Tarih: 2026-12-14

## Sorun

"Oyun için bilgisayar" sohbetinde 9 bilgisayarın yanında 20 fare / fare altlığı listelendi. Kural seti
(0225) bunları tanıyordu ama `soft_penalty` yalnız alta itiyor; ana ürün azsa liste onlarla doluyordu.

## Karar

`SEARCH_ELIGIBILITY_V2=on` (ve `SEARCH_RULES_MODE=on`) iken, ürün türü tanınan ana ürün sorgusunda en
az 3 ana ürün varsa kural setinin aşağı ittiği başlıklar sonuçtan çıkar. Üç durum: **uyuyor** ve
**belirsiz** (kural eşleşmeyen) kalır, **çelişen** elenir. Aksesuar istenen sorguda ve türü tanınmayan
sorguda davranış değişmez. Yeni negatif kelime listesi yoktur.

## Gerekçe

Az ve doğru sonuç, ilgisiz dolguyla uzun listeden iyidir. 3 eşiği, kural yanılırsa sonucun tamamen
boşalmasını önler.

## Reddedilen

Bütün `soft_penalty` kurallarını `hard_exclude` yapmak (eşiksiz eleme, yayınlanmış kural setini
değiştirir); sohbet katmanında başlık süzmek (ana sayfa ile ayrışır).
