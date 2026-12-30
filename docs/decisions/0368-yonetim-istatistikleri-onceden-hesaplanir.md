# 0368: Yönetim sayfalarının ağır sayımları önceden hesaplanır

## Karar

- Mağazalar (liste ve ayrıntı), Beslemeler, Katalog kalitesi ve SEO tanısı, büyük tabloları sayan
  değerleri `admin_stat_snapshot` tablosundan okur (0164). Sayfa açılışında `offer`,
  `feed_source_offer`, `product` ya da `offer_image` taraması yapılmaz.
- Değerleri web imajındaki `/app/tools/admin-stats.mjs` günde bir hesaplar (salt okunur işlemler,
  bölümler tek tek, `job_run` işi `admin_stats`). Zamanlayıcı onayla kurulur:
  `batch-timers admin-stats --confirm`. `install` onu kurmaz.
- Her bölümde son hesaplanma zamanı görünür. Hesaplanmamış ya da okunamayan değer "—" olur, sıfır
  olmaz. Başarısız bölüm önceki sonucunu eski zamanıyla korur. Bölüm içinde başarısız olan kalite
  denetimi ya da sitemap sayımı da son iyi değerini ve zamanını korur.
- Aynı anda tek koşu: oturum düzeyi danışma kilidi; ikinci koşu `skipped_locked` yazıp çıkar.
- 1 milyondan büyük `offer_image` için galeri durum sayıları planlayıcı istatistiğinden gelir ve
  "yaklaşık" diye etiketlenir.
- `readOnly` sınırı (en çok 30 sn) değişmez; uzun süre yalnız toplu işe özel `batchReadOnly` ile
  verilir.

## Gerekçe

Üretimde yaklaşık 28 milyon ürün, 30 milyon teklif, 36 milyon besleme üyeliği ve 153 milyon görsel
var. Tam sayımlar 5–8 sn'lik istek sınırını aşıp dört sayfayı 500'e düşürüyordu.

## Reddedilen alternatifler

- Yalnız zaman aşımını artırmak: sayfa dakikalarca bekler, veritabanı her açılışta aynı yükü alır.
- İndeks eklemek: tam sayım yine bütün satırları gezer; ek indeks yazma maliyeti getirir.
- Süreç içi ya da Redis önbelleği: ilk açılış yine ağır sorguyu istek yolunda çalıştırır ve her
  dağıtımda boşalır.
- Sayaçları yazma yolunda güncellemek: besleme ve fiyat toplama davranışını değiştirir.
