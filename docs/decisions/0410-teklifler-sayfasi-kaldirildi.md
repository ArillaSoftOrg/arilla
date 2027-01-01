# 0410 — `/teklifler` sayfası kaldırıldı

**Tarih:** 1 Ocak 2027
**Durum:** Kabul edildi. 0114'ün 1. maddesindeki `/teklifler` sayfasını kaldırır; kur, tıklama ve aktarım kuralları sürer.

## Karar

Eşleşmemiş teklifleri listeleyen `/teklifler` sayfası ve liste sorgusu kaldırıldı. Teklifler veritabanında
kalır; eşleştirme ve katalog yayını değişmez. Ürün sayfasındaki yurt dışı teklif bölümü ve `feed_offers`
tıklama yüzeyi durur. Eski adres 404 döner.

## Gerekçe

Ürün karşılaştırmadır; karşılaştırılamayan ilanların düz listesi buna hizmet etmiyordu. Yurt içi sekmesi
TL dışı milyonlarca satırı elediği için zaman aşımına düşüyordu.

## Reddedilen alternatif

Sorguya süre sınırı ve yeni kısmi indeks ekleyip sayfayı tutmak. Yalnız yurt dışı sekmesini bırakmak.

## Açık

`/teklifler` aramasına ait indeksler (0067, 0069) duruyor. Başka kullanan olmadığı doğrulanınca ayrı bir
migration ile kaldırılabilir.
