# 0406: İzlenen ürünlerde günlük mağaza fiyatı

Tarih: 1 Ocak 2027.

## Karar

- Cimri piyasa geçmişi olan ürünlerin mağaza teklifleri günde bir kez sunucudan okunur (`python -m market.watch`,
  `arilla-market-watch.timer`). Yalnız `market/watch.py` `STORES` listesindeki mağazalar.
- Karar 0389 sınırları geçerlidir: robots.txt'e uyulur, istemci kendini tanıtır, 401/403/429/503'te o mağaza
  koşu boyunca bırakılır; proxy, tarayıcı taklidi, başsız tarayıcı yoktur. Sunucuya kapalı mağazalar (Hepsiburada,
  n11, PttAVM, A101, Watsons ve diğerleri) eklenmez.
- Cimri sunucudan okunmaz.
- Okunan fiyat `price_point`'e yazılır; `market` yöntemli `price_drop` satırları her koşuda yeniden hesaplanır.
  Son fiyattan %40'tan fazla düşük ya da %60'tan fazla yüksek okuma güvenilmez sayılır ve yazılmaz.
- Grafik: Cimri geçmişinin son gününden sonraki günler takip edilen mağazaların en düşük fiyatıdır; not bunu söyler.
- Takip edilemeyen ürünler yayından kaldırılır (silinmez, `publication_state = 'held'`).

## İzin dayanağı

Mağaza izni **yoktur**. 1 Ocak 2027'de kullanım şartlarında otomatik okuma yasağı taraması yapıldı; yasak bulunan
mağazalar (Markafarma, Trendruum) çıkarıldı. Bu hukuk incelemesi ve izin değildir; riski işletici kabul etti.

## Reddedilen

- 25 mağazayı 0389 toplayıcısına eklemek: site haritası, kaynak politikası ve migration gerektirir; yalnız birkaç
  ürün bağlantısı izlenecek.
- Cimri eklentisine otomatik sayfa gezdirmek: erişim engelini aşmak olurdu.
