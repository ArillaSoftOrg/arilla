# 0338 — Dikkat listesi: gecikme hesabı, baş isim havuzu, güncellik uyarısı

## Karar

- `job_run` "son deneme" hesabında `detail.outcome` alanı olmayan koşu artık sayılır. Karşılaştırma
  `NULL` döndüğü için `partial` koşular atlanıyor, panel `head_pool` ve `feed_daily` için yanlış
  "zamanında çalışmadı" uyarısı veriyordu.
- Baş isim havuzu sıralamasında sabit anahtarlar `::int` ile yazılır; çıplak sayı Postgres'te kolon
  sırası sayılıyordu (42P10).
- `search_head_pool_key.condition` 2.000 karaktere kırpılır. Kolon yalnız tanı içindir; anahtar
  koşulun tamamından üretilir.
- Tarayıcıyla toplanan mağazaların (toplama kaynakları) eski fiyatı `warning` değil `info` olur
  (kullanıcı kararı: güncellik şu an önemli değil). AliExpress ve diğer mağazalarda uyarı sürer.

## Reddedilen alternatif

Kısıtı migration ile genişletmek: okunmayan bir kolon için şema değişikliği gerekmez.
Bulguları tamamen kaldırmak: bilgi satırı durumun görülebilmesini korur.
