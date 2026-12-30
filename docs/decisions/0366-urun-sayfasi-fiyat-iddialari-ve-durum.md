# 0366: Ürün sayfasında fiyat iddiaları, kullanıcı durumu ve stok dışı görünüm

## Karar

- **"Daha uygun fiyatlı alternatifler"** yalnız iddiayı kanıtlayan adayları gösterir
  (`findCheaperAlternatives`): iki tarafta doğrulanmış TRY teklifi, stokta olmadığı bilinmeyen
  alternatif teklifi, hem ürün fiyatı hem kargo dahil toplam mevcut ürünün en düşüğünden kesin
  olarak az, aynı hacim/ağırlık/paket, bedene/boyuta göre değişen fiyat yok. Aday kalmazsa bölüm
  gizlenir. `findAlternatives` (sohbet, mobil) değişmez.
- **Düşüş sayısı** "N kez fiyat düştü" diye söylenir; `drop_count_90d` daha uygun dönem sayısı
  değildir.
- **Kaydet ve alarm durumu** sunucudan okunur (`getProductUserState`); yazan ve silen server
  action'lar ürün sayfalarının istemci önbelleğini düşürür.
- **Stok dışı** teklifte durum düğmeden önce söylenir, çıkış "{mağaza}'da kontrol et" adıyla
  ikincil görünür, "En uygun fiyat" etiketi konmaz. Katalog geriden gelebileceği için çıkış
  kaldırılmaz.

## Gerekçe

Sayfa kanıtlamadığı bir fiyat iddiasında bulunuyor, yaptığı işlemi unutuyor ve satılmayan ürünü
satılan gibi sunuyordu.

## Reddedilen alternatifler

- Başlığı "Benzer ürünler" yapıp fiyat süzgeci koymamak: karşılaştırma vaadi kaybolur.
- Süzgeci `findAlternatives` içine koymak: sohbet sıralaması ve mobil sözleşmesi de değişirdi.
- Stok dışı teklifin bağlantısını kaldırmak: stok bilgisi eski olabilir.
