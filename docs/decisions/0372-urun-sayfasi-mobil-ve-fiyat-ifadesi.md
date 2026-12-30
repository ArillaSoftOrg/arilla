# 0372 — Ürün sayfası: "son görülen fiyat", mobil çubuk, galeri, seçenekler

## Karar

- Güncel olarak doğrulanamayan fiyat "Son görülen fiyat" diye ve son gözlem günüyle gösterilir
  (fiyat bloğu, alarm paneli, sohbet alarm paneli, mobil çubuk). Ölçüt yeni değildir: geçmişin
  `STALE_AFTER_DAYS` sınırı ya da kaynağın "güncel değil" işareti.
- Doğrulanamayan fiyatta mağaza listesi rozeti "En uygun fiyat" yerine "Son görülen en düşük
  fiyat" olur.
- "Son 90 günün en düşük fiyatı" gece hesaplanan yüzdelikten değil, gözlemlerden kurulur:
  güncel fiyat, pencerenin başına uzanan geçmiş ve fiyatın penceredeki en düşükten büyük olmaması.
- 768 px altında sayfa sonuna `position: sticky` bir fiyat ve mağaza çubuğu eklenir; birincil
  çıkışla aynı `/git` adresini ve stok dışı görünümünü kullanır.
- Galeri `scroll-snap` ile kaydırılır; dokununca yerel `<dialog>` içinde tam ekran açılır ve
  yakınlaştırılır. Kütüphane eklenmez.
- Kategori izi düz metindir; kategori sayfası olmadığı için bağlantı üretilmez.

## Gerekçe

Eski bir gözlem büyük puntoyla "güncel" diye sunuluyordu; mağaza düğmesi telefonda ilk ekranın
altında kalıyor ve kaydırınca kayboluyordu.

## Reddedilen

- `position: fixed` çubuk: içeriğin ve altbilginin üstünü kapatır, ayrıca boşluk ayarı ister.
- Galeri/yakınlaştırma kütüphanesi: tarayıcının kendi kaydırması ve `<dialog>` yeterli.
- "Güncellendi" süresini eşik sonrası gizlemek: kullanıcı fiyatın ne zaman görüldüğünü bilemez.
