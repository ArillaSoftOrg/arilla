# 0391 — Eşleşmemiş TL teklifleri için kısmi indeks

## Sorun

`/teklifler` yurt içi sekmesi üretimde zaman aşımına uğradı (31 Aralık 2026).
`offer_unmatched_recent_idx` para birimini taşımaz; en son görülen eşleşmemiş teklifler
yurt dışı olduğunda sorgu, 25 TL satırı bulana kadar indeksi okuyup satırları tek tek
eler. Üretim EXPLAIN'i bu planı doğruladı.

## Karar

`offer (last_seen_at DESC, id DESC) WHERE product_id IS NULL AND is_active AND
currency = 'TRY'` kısmi indeksi (`0175`, `kind: concurrent`). Sorgu değişmez.
`offer_unmatched_recent_idx` yurt dışı sekmesi için kalır.

## Ölçüm (yerel, sentetik: 5,8M teklif, 4M USD ve 1M TL eşleşmemiş)

| Sorgu | Önce | Sonra |
| --- | --- | --- |
| Yurt içi, en yeni, 1. ve 50. sayfa | 0,7–0,9 sn, 4M satır elenir | < 1 ms |
| Yurt içi, fiyat sıralaması | 1,5–1,7 sn | 0,38 sn |
| Yurt içi, en yeni, hiç TL teklifi yokken | 1,1–1,4 sn | < 1 ms |
| Yurt dışı | < 1 ms | değişmez |

Süreler sıcak önbellekte, uygulamanın kullandığı özel planla alındı; genel planda da
indeks seçilir. İndeks satır başına ~32 bayt (1M satır = 30 MB). `current_price` ve
`in_stock` güncellemelerinde HOT oranı değişmez.

## Bilinen sınır

Fiyat sıralaması indeksten sıra alamaz: eşleşmemiş TL tekliflerinin tamamını okuyup
sıralar; süre bu sayıyla doğru orantılı büyür. Birkaç milyona çıkarsa 4 sn'lik süre
sınırına yaklaşır ve ayrıca ele alınır.

## Reddedilen

- `current_price` üzerine ikinci indeks: fiyat değişimlerinin HOT olmasını bozar (0185).
- `in_stock`'u indeks koşuluna eklemek: stok değişimlerini HOT dışına iter.
- Mevcut indeksi `currency` ile genişletip değiştirmek: yurt dışı sorgusu `<> 'TRY'`
  olduğundan sıralı okuma avantajı kaybolurdu.
- Süre sınırını ya da ön katman zaman aşımını büyütmek: sorunu gizler.
