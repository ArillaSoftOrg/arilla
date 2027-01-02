# 0417: Yönetim genel bakışı yapılacak işten başlar

Durum: kabul (2 Ocak 2027, Y4-B2). 0332'nin dört gruplu yerleşiminin ve 0084'ün iki sütunlu düzeninin yerine geçer.

## Karar

Sayfa sırası: yapılacaklar (eşleştirme onayı, yeni mesaj, dikkat isteyen mağaza, başarısız toplama) → şimdi dikkat
isteyenler ve veri boru hattı yan yana → sorunlu mağazalar → öne çıkan sayılar ve site trafiği → ziyaretçi eğilimi,
mağaza çıkışı, sonuçsuz aramalar → kalan bütün göstergeler.

- Hiçbir gösterge kaldırılmaz; hiçbiri iki kez gösterilmez.
- Yalnız mevcut okuma fonksiyonları kullanılır; yeni sorgu, tablo ya da sunucu eylemi yoktur.
- Grafik ve sorgu listesi kendi `Suspense` sınırındadır; izleyicinin yeteneği yoksa hiç okunmaz.
- Verisi olmayan taslak kartları (olumsuz AI değerlendirmesi, yayını eksik trend, ürün bildirimi) eklenmez.

## Reddedilenler

- Yalnız kutuların sırasını değiştirmek: yapılacak iş yine sayıların arasında kalırdı.
- Eksik kartlar için yeni sunucu sorguları: bu aşamada backend geliştirmesi yok.
