# 0387 — "parka" ve "puffer" mont grubunda

Tarih: 2026-12-31

## Sorun

"siyah erkek mont" sohbette çoğunlukla yelek ve takım ceketi getirdi. Sözlükte mont = ceket = kaban =
jacket = coat; "parka" ve "puffer" yoktu, İngilizce başlıklı gerçek montlar bu yoldan eşleşmiyordu.

## Karar

İki yüzey `ceket` eş anlam grubuna eklenir (0173). Ölçü: `bench:search`, `use-erkek-mont` ve
`use-siyah-erkek-mont` (`regression`), dağıtımdan önce ve sonra.

## Sınırlar

- Yelek ve takım ceketi elemesi bu kararın konusu değildir.
- "Puffer vest" gibi yelekler de "puffer" sözüyle aday olabilir.

## Reddedilen

"mont"u ceketten ayırmak (İngilizce "jacket" / "coat" başlıklı montlar kaybolur); sorguya özel yasak listesi.
