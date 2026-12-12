# 0291 — Önceki ürün sonuçları kompakt önizleme olur

**Karar.** Sohbette bir arama bloğundan SONRA yeni kullanıcı mesajı varsa, o bloğun ürün ızgarası
(ve alternatifler şeridi) kompakt önizleme olarak başlar; en son kullanıcı mesajından sonraki blok
tam ızgaradır. Kompakt: iki satır kare görsel (masaüstü 8, tablet 6, mobil 4 sütun; konteyner
≥800 / ≥520 px eşikleri), 12 px yarıçap, 6 px boşluk, ürün adı/fiyat/satıcı/eylem yok, `fit: contain`
(kırpma yok). Son hücrede gerçek gizlenen sayı: `toplam − (hücre − 1)`; altında "N ürün · Tüm
sonuçları görüntüle". Tıklayınca aynı tam ızgara (sunucuda zaten çizilmiş; yeni katalog/model
çağrısı yok) açılır, "Sonuçları küçült" geri alır. Sütun ve "+N" seçimi CSS container query ile
yapılır (ölçüm/JS yok, yerleşim kayması yok); açık durum bileşende tutulur.

**Kapsam dışı (dokunulmaz).** Yanıt metinleri, araştırma yanıtları, kaynaklar, karşılaştırma
tabloları, sıralama sekmeleri, 9 kartlık önizleme (açılan tam ızgarada aynen), arama/embedding/AI.

**Karar 0249'u değiştirir:** önceki bloklar artık varsayılan olarak kompakttır (açılınca 0249 gibi).

**Reddedilen.** İstemcide sütun ölçümü (hidrasyon sonrası sıçrama); bloğu silmek (bağlam kaybı).
