# 0264 — Ana sayfa Keşfet: kategori/fiyat kuralları sorguda, dinamik masonry doldurma

**Karar.** Ana sayfa `#kesfet` artık `discovery_slot`/12'lik vitrin yerine `getHomeDiscoverFeed` havuzunu
(en çok 60 ürün) kullanır. `/kesfet`, arama, sohbet ve diğer listeler değişmedi.

**Kurallar (sorgu seviyesinde, gevşetilmez).** Yalnız Kadın/Erkek giyim (iç giyim ve mayo hariç), Ayakkabı, Çanta,
Moda aksesuarları, Parfüm, Elektronik (telefon, kulaklık, hoparlör, dizüstü, tablet, akıllı saat/bileklik, aksiyon
kamera, drone, projeksiyon, konsol) ve teknolojik aksesuarlar (telefon aksesuarı, klavye/mouse, kordon, kamera/oyun
aksesuarı, şarj cihazı) kategori ağaçları (`category.path` öneki, alt kategoriler dahil, `is_discoverable`).
`elektronik/bilesen`, `bilgisayar/bilesen` ve `guc-batarya/batarya` (yedek parça/pil) hariç. Gösterilen güncel
(doğrulanmış, stoklu, TRY) en düşük teklif ve `product.min_price` en az 250 TL (25.000 kuruş); fiyatsız/geçersiz
ürün girmez. Yeterli ürün yoksa kural gevşemez: daha az ürün (hatta boş durum) gösterilir.

**Çeşitlilik.** Aday kategori başına en çok 60 (kategori indeksi), grup başına 40 tutulur; moda %45 / parfüm %15 /
elektronik %40 paylarıyla `rank/pay` harmanı (`interleaveCandidates`), aynı `model_key`/başlık bir kez. Kırık/kaldırılmış
görsel kaydı olanlar elenir; aktif ≥400 px görselli ürünler grup içinde öne alınır. Başlık-görsel uyumsuzluğu için
veride sinyal yok; ele alınamadı.

**Dinamik doldurma.** Havuz kartlarından ilk 12'si görünür, kalanı `hidden` (görsel indirilmez) gelir. `MasonryGrid`
`fill`: en kısa sütun önce; sütunlar ~2 ekran yüksekliğine (1400–2600 px) ulaşana dek sıradaki kart açılır, sonra
uçlar `runFill` ile dengelenir (en uzun sütunu `slack`ten fazla aşan aday gizli kalır → sürekli büyüme yok). Açılan kart
kapanmaz, kilitli konumlar oynamaz. Havuz sınırı aşılmaz; sunucu 10 dk süreç içi önbellek ve tek-uçuş kullanır.

**Reddedilen.** Filtreyi arayüzde gizlemek; fiyat/kategoriyi gevşeterek doldurmak; sonsuz yükleme.
