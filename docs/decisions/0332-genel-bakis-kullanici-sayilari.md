# 0332 — Genel bakışta kullanıcı sayıları, gruplu göstergeler, gelen kutusu ve AI tavanları

## Karar

- Genel bakışta toplam hesap, bugün/7/30 günlük yeni kayıt (önceki dönemle adet farkı) ve
  bugün/7 günlük aktif kullanıcı gösterilir. Günler Europe/Istanbul takvim günüdür.
- Göstergeler dört grupta: kullanıcılar, kullanım ve gelir, AI maliyeti ve günlük tavanlar,
  katalog ve sistem.
- Durumu `new` olan gelen kutusu mesajları "Şimdi dikkat isteyenler"e girer (`messages.read`).
- Günlük model çağrısı tavanlarının doluluğu gösterilir (`ai.read`); %80'de uyarı.

- Kampanya alabilecek hesap sayısı gösterilir (`marketing.manage`); kampanya gönderiminin alıcı
  kuralıyla (0048) aynı sayımdır, ayrı bir "izinli" tanımı yoktur.

## Gerekçe

Kullanıcı sayısı panelin ilk bakışta cevaplaması gereken sorudur; bekleyen mesaj ve dolan tavan
ayrı sayfaya girilmeden görülmelidir.

## Reddedilen alternatif

- Kullanıcı listesine toplam sayı eklemek: 0049 listede toplam sayımı dışarıda bırakır, değişmedi.
- Aktif kullanıcı için önceki dönem kıyası: yalnızca son aktiflik saklanır, geçmiş dönem hesaplanamaz.
