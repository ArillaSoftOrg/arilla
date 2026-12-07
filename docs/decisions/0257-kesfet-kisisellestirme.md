# 0257 - Keşfet kişiselleştirme ve kategori dağılımı

## Karar

- `/kesfet` en üstte "Senin için" bölümü gösterir. Girdi: kullanıcının kendi
  rızalı `user_activity_event` kayıtları (son 90 gün): bakılan ürün (ağırlık 1),
  mağazaya çıkış (3), son 10 arama metni (2; yalnızca kategori adıyla eşlenir).
  En güçlü 4 kategoriden günlük deterministik, dönüşümlü seçim yapılır; kullanıcının
  zaten baktığı ürünler çıkarılır.
- Sinyal yoksa (yeni kullanıcı, analitik rızası yok) bölüm hiç render edilmez;
  sayfa herkese açık günlük listeyi gösterir.
- Günlük `discovery_slot` üretimi curated havuzu kategoriler arasında dönüşümlü
  sıralar; ardışık 20'lik blok tek kategoriye dolmaz. Slot yoksa
  `getHomepageProducts` (kategorilere dağıtılmış) devreye girer.

## Gerekçe

Kural 1-2: istek yolunda model ve benzerlik hesabı yok; yalnızca SQL okuması.
KVKK: yeni veri toplanmaz, yeni depo yoktur; rıza yoksa olay zaten yazılmamıştır.

## Reddedilen

- Arama metnini her istekte arama motorundan geçirip sonuç kategorilerini çıkarmak:
  DB yükü, istek yolunda ağır iş.
- Çerezle anonim profil: rıza ve KVKK yükü; `/kesfet` zaten girişli erişimdir.
- Embedding ile "benzer ilgi" hesabı: kural 2.

## Bilinen sınır

Arama metni → kategori eşlemesi kategori adının metinde geçmesine dayanır; ürün
başlığı eşlemesi yoktur. Asıl güçlü sinyal bakılan ürün ve mağazaya çıkıştır.
