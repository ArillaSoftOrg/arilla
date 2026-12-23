# 0243 — Hepsiburada ve Trendyol için toplu kategori/marka yazımı (açık onaylı istisna)

Tarih: 5 Aralık 2026.

**Karar:** Kullanıcı onayıyla, karar 0139 §7 kapısı (≥300 insan etiketi, Wilson alt sınırı ≥0,80)
yalnızca `hepsiburada` ve `trendyol` kaynakları için uygulanmadan `classify products --merchant … --confirm`
(kural sürümü 6) üretimde çalıştırıldı. Başka kaynağa genişlemez.

**Sonuç:** Hepsiburada 8.913 üründe 5.715 kategori ve 8.746 marka; Trendyol 2.717 üründe 199 kategori ve
91 marka. Hata 0. İncelemede kalan: Hepsiburada 3.198, Trendyol 29. Yalnızca boş alanlar yazıldı.

**Süreklilik:** Otomatik aktarım (0228) bu iki kaynakta başarılı yayından sonra aynı komutu çalıştırır;
yalnızca boş alanlar yazılır. Hata alarm üretmez, `job_run.detail.classify_failed` olarak görünür.
Diğer toplama kaynakları (n11, PttAVM, Pazarama) kapsam dışıdır.

**Gerekçe:** Toplanan ürünler kategori ve marka filtrelerinde görünmüyordu.

**Kabul edilen risk:** Doğruluk ölçülmedi; yalnızca küçük rastgele örnek gözle incelendi. Bilinen kusur:
bazı dizüstüler bileşen/klavye-mouse altında kalabilir.

**Geri alma:** Yazımlar `product_classification` izindedir; kural düzeltilince
`classify products --owned-only` bu işin yazdığı değerleri günceller ya da kaldırır.

**Reddedilen:** Yazmadan önce 300 insan etiketi toplamak (kullanıcı beklememeyi seçti).

**Genişletme (6 Aralık 2026):** Kullanıcı onayıyla `n11` ve `pttavm` de otomatik sınıflandırma
kapsamına eklendi. Salt okunur rapor (kural 6): n11 20 üründe 20 kategori/20 marka, PttAVM 48 üründe
48 kategori/12 marka; kategori kanıtı hep mağaza kategori yolu, hata 0. Örnek küçüktür; doğruluk
ölçülmedi. Pazarama, Gratis ve Rossmann kapsam dışıdır.

**Düzeltme (6 Aralık 2026):** Otomatik adım `classify products --confirm` komutunu çalıştırıyordu ve
bu komut kendi yazdığı ürünleri yeniden karara sokar. Kural sürümü yükselince (7) onaysız kategori
değişimi/silme yazacaktı (Hepsiburada'da ölçülen: 457 değişim, 33 silme). Otomatik adım artık
`--fill-empty-only` ile çalışır: yalnızca boş marka/kategori dolar, dolu değer değişmez, silinmez.
Kural güncellemesiyle değişim ve silme `--owned-only` yoluyla, kullanıcı onayıyla ve önceden
`classify recheck` çıktısındaki `old_category_id` saklanarak yapılır (`product_classification` eski
değeri tutmaz).
