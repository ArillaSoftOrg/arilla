# 0408 — Ürün başlığındaki fiyat satın alınabilir teklifindir

## Sorun

Başlık kargo dahil en düşük TL teklifinin fiyatını stoktan bağımsız yazıyor, ana düğme ise stokta
olan teklife gidiyordu. Boyut seçilmemişken "Başlangıç fiyatı" tükenmiş boyutu sayabiliyordu. Yurt
dışı teklifler arasında başlığa en yeni gözlenen çıkıyordu, daha uygunu değil.

## Karar (`packages/core`; web ve mobil API aynı görünümü okur)

- Başlık fiyatı, liste fiyatı ve "son 90 günün en düşüğü" iddiası ana düğmenin gittiği teklifindir
  (stokta, yoksa stoğu bilinmeyen; 0130).
- "Başlangıç" ve seçenek "…'den" fiyatları aynı sırayla satın alınabilir satırlardan okunur.
- İlgili tekliflerin hepsi tükenmişse fiyat "Stokta yok, son fiyat" diye sunulur, hiçbir üstünlük
  iddiası yapılmaz. (Güncel doğrulanamayan fiyatta "Son görülen fiyat" etiketi aynen durur.)
- Yurt dışı teklifler kendi aralarında sıralanır (`compareForeignOffers`): kaynağın son sürümünde
  olanlar önce; TL kuru olanlar TL karşılığına göre; kuru olmayanlar yalnız kendi para biriminde.
  Kargo, gümrük ve vergi bilinmediği için "en uygun" rozeti verilmez. 0121 ve 0127'deki "en yeni
  gözlenen önce" sırasının yerini alır.
- Öncelik değişmez: TL teklifi varken (tükenmiş olsa da) başlık TL'dir. Farklı boyutlar
  kıyaslanmaz.

## Reddedilen

- Tükenmiş teklifi listeden ya da başlıktan kaldırmak: stok bilgisi eski olabilir (0366).
- Yurt dışı tutarı TL teklifleriyle yarıştırmak: toplam doğrulanmadı (0121).

## Bilinen sınır

Kart, arama ve bütçe süzgeci `product.min_price` okur; bu özet tükenmiş teklifleri de sayar
(`refresh_product_aggregates`). Düzeltmesi migration ve toplu iş değişikliği ister, ayrı iştir.
