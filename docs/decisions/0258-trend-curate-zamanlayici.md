# 0258 — Trend-ürün eşleştirme günlük çalışır

**Tarih:** 7 Aralık 2026

## Bağlam
- `/trendler` boştu: 47 yayında trendin `trend_product` bağı yoktu. `curate` (karar 0077) yalnızca elle
  çalışıyordu; hiçbir zamanlayıcı yoktu.
- 7 Aralık: kuru koşu 50 profilde tamam=4, az=12, gizli=19, boş=15 verdi. Dört "tamam" trend elle yazıldı
  (kullanıcı onayı).
- Eşleştirme aday süzgeci stok, fiyat ve görsel ister; bunlar değiştikçe bağlar bayatlar.

## Karar
- `arilla-trend-curate` zamanlayıcısı her gün 05:30 UTC `python -m curate --apply --allow-remote` çalıştırır
  (`batch-timers` listesinde). Kural tabanlıdır: model, Jina veya ücretli çağrı yok.
- Yalnızca `curation='auto'` trendler yazılır (karar 0147); `manual` trendlere dokunulmaz.
- Eşik altına (4) düşen trendin bağları temizlenir; sayfa bu trendi zaten gizler.

## Gerekçe
Bayat bağ, stokta olmayan ürünü vitrinde bırakır. Günlük tazeleme maliyetsizdir ve geri dönüşlüdür:
yeniden koşturmak yeterlidir.

## Reddedilen
- Elle koşu: unutulur, vitrin bayatlar.
- `--allow-remote` olmadan: uzak veritabanına yazım reddedilir; zamanlayıcı çalışmazdı.
- Embedding tabanlı eşleştirme: bu karar kapsamı dışı; profiller kural tabanlı kalır (0077).

## Sonuç
Kurulum: `sudo /opt/arilla/vps/bin/batch-timers install` (root, elle). Kapatmak:
`systemctl disable --now arilla-trend-curate.timer`.
