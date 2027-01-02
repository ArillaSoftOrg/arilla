# 0421: Yönetim paneli, kullanıcı yönetimi ve analitik ekranları (Y4-C2)

Durum: kabul (2 Ocak 2027). 0419'un ortak dilini kalan iki menü grubuna uygular.

## Karar

- Arama ve filtre tek kartta; listeler başlıklı panelde, dar ekranda kart görünümünde.
- Liste üstü göstergeler yalnız ekrandaki sayfadan hesaplanır ve "bu sayfadaki" diye adlandırılır.
- Kullanıcı yolculuğu dört bölümdür: kayıt/giriş/rıza, arama, alışveriş etkileşimleri, fiyat alarmları.
  Dönüşüm hunisi çizilmez. Davet ve bonus toplamları bu ekrandan kaldırılır; sorgu, tablo ve kayıtlar durur.
- Günlük sütun grafikleri zaten okunan seriden çizilir; satırı olmayan gün 0'dır (tam sayım toplamları).
- Gelir ekranında mağaza yönlendirmesi, doğrulanmış dönüşüm ve komisyon ayrı bölümlerdir; bilinmeyen "—" kalır.
- Veri zekâsı tek sayfada kalır; bölüm içi bağlantılarla beş bölüme ayrılır.
- Rapor rotaları duyarlılık testinin sayfa listesindedir.
- Dönüşüm kartı "kayıt sayısı"dır: `conversion` tablosundaki her durum sayılır, doğrulanmış satış değildir.
- Üretim bayrağı kapalıyken "Üret" düğmesi gösterilmez; teknik üretilebilirlik ayrı sütundur. Sunucu kapısı aynıdır.
- Bilinen sayfa yolları, ülke ve cihaz kodları yalnız gösterimde Türkçeleşir; gerçek yol altta kalır.

## Reddedilenler

- Toplam hesap, aktif kullanıcı gibi liste göstergeleri için yeni sayım sorgusu.
- Gelen kutusuna ayrı ayrıntı rotası: mesaj listede tam okunur, yeni rota yeni okuma ve denetim yolu ister.
- Veri zekâsını alt sayfalara bölmek: veri erişim yolları değişir.
