# 0306 — Sohbette alışveriş yanıtının düzeni, öne çıkan kartlar ve adaptif ızgara

> Karar 0348 ile değişti: öne çıkanlar ve değerlendirmenin sırası değişti: metin bitmeden kart çizilmez.

Durum: kabul (yalnız arayüz; 0282, 0300 ve 0302'nin yerleşim maddelerini günceller)

## Karar

1. Arama turunun sırası: ürün sayısı (adımlar varsa tek açılır satır) → giriş metni → öne çıkan
   ürün kartları → değerlendirme → açıklama oyu ve kopyala → sıralama sekmeleri → ızgara →
   alternatifler → takip önerileri.
2. Öne çıkanlar danışman seçimleridir (0302). Ürünle eşleştirme yalnız `productId` iledir; rozet
   `pick.label`, gerekçe ve uyarı doğrulanmış model metnidir. Kart fiyatı gerekçenin yazıldığı
   fiyattan farklıysa model metni değiştirilmez, ikinci fiyat ayrıca yazılır.
3. Değerlendirme turun "Seçtiklerimiz" sonucuna bağlıdır: sekme değişince ve geçmiş sohbette kalır.
   Eski turlarda yalnız kayıtlı değerlendirme okunur; yeni model çağrısı yoktur.
4. Sohbet ızgarasının sütun sayısı kategoriye ya da sabit kırılıma değil, ölçüme bağlıdır
   (`lib/masonry/masonry-columns.ts`):
   - ürün şekli = görselin doğal oranı x analizle bulunan ürün kutusunun oranı; ilk 8 görselin medyanı;
   - asgari kart genişliği: ince-uzun (<= 0,6) 108 -> 175 px, dengeli 160 -> 260 px,
     geniş (>= 1,15) 190 -> 290 px (360 px -> 960 px kapsayıcı arasında doğrusal);
   - fiyat metni ve iki aksiyonun kapladığı genişlik bu asgarinin altına inilmesine izin vermez;
   - `sütun = floor((genişlik + boşluk) / (asgari + boşluk))`, en az 2; sonuç azsa boş sütun açılmaz.
   960 px sütunda ince ürün 5 sütun (181 px) verir; 6 sütun 148 px olurdu ve rozet ile iki aksiyona
   yetmez. Beş, sabit bir tavan değil ölçünün sonucudur.
5. Karar verilene kadar kartlar yer tutar ama boyanmaz (en çok 600 ms); sonra gelen görsel sütun
   sayısını değiştirmez. Sekme değişiminde karar korunur. 130 px'ten dar kartta ürün adı iki satırdır.
6. Önizleme yaklaşık üç satırlık dolumdur (sütun x 3, en az sütun x 2; yaklaşık 1,6 ekranı aşmaz).
7. Kopyala her genişlikte görünür.

## Gerekçe

Metin kutusu biçimindeki öneriler ürünü göstermiyordu; değerlendirme sekme değişince ve yeni
mesajda kayboluyordu; iki/üç sabit sütun ince ürünlerde alanı boşa harcıyordu.

## Reddedilen alternatifler

- Justified ya da mixed-span ızgara: tüm oranlar baştan gerekir veya okuma sırası bozulur.
- Yalnız CSS `auto-fill`: ürün şeklini göremez.
- Sütun kararı beklenirken CSS varsayılanıyla boyamak: yerelde 50 ms sonra 3 -> 5 sütun sıçraması
  ölçüldü (kayma puanı yaklaşık 0,7).
- Fiyatı model metninde dize değiştirerek güncellemek: doğrulanmış metni bozar.

## Sınırlar

- CORS vermeyen görselde ürün kutusu ölçülemez; dosya oranı kullanılır.
- Değerlendirme geç geldiğinde okunan içerik yerinde tutulur; öne çıkanlar görünümün üstünde kalabilir.
- Gönderimden sonra alta kaydırma (0201, 0300) değişmedi.
