# 0399 — Ortak ürün kartı: "Sade Raf" (Design System 2.0, PR 9)

## Karar

Keşfet, arama, sohbet, Fiyatı Düşenler ve Kaydettiklerim aynı kart düzenini kullanır (görsel onay:
A alternatifi). Alarmlarım liste düzenini korur (kart ızgarası reddedildi): kutusuz satır, mat
küçük görsel, en çok iki satır ad, güncel fiyat, alarm koşulu ve durumu, "Kaldır".

- Kutu ve kenarlık yok; görsel `--radius-lg` köşeli, mevcut mat zemini üzerinde (karar 0347).
- Sıra: görsel, marka, en çok iki satır ad, belirgin fiyat (17 px, 700), mağaza ya da "N mağaza".
- Favori görselin sağ üstünde, nötr (dolu kalp = kayıtlı); sohbette "⋯" marka satırında. İkisi de
  her zaman görünür (karar 0282'deki "imleç gelince göster" kalktı).
- İndirim ve düşüş yalnız `--save`. Karar 0379'daki `--drop-strong` / `--warning` renk kademeleri
  ve "001 / 012" sıra numarası kalktı. Yeni lime kullanımı yok.
- Marka, mağaza, favori ve indirim yalnız o yüzeyin mevcut verisinde varsa gösterilir. Yer tutucu
  markalar ("Diğer", "Markasız", "Genel Markalar") yazılmaz. Renk bilgisi hiçbir kart verisinde
  yoktur, gösterilmez.
- Görselsiz üründe mat yerine temaya uyan nötr `--surface` yer tutucu; fotoğraflarda mat değişmez.
- Fiyatı Düşenler'de fiyat, eski fiyat ve "↓ %N" alt alta, sola hizalı.
- Sütun sayıları, masonry, görsel oranları ve görsel yükleme değişmez.

`ProductCard`'ın `quiet` görünümü bu standarttır ve bileşenin varsayılanıdır.

## Kapsam genişlemesi (1 Ocak 2027, kullanıcı onayı)

Standart bütün ürün gösterim yüzeylerine uygulanır: ana sayfa, Keşfet, trend ayrıntısı, katalog ve
görsel arama, internet sonuçları, sohbet, benzer ürünler, bağlantı araması, canlı alışveriş ve ikinci
el, geçmiş, hesap, kaydedilenler, paylaşılan sohbet, Fiyatı Düşenler, Fırsatlar, ürün sayfası
alternatifleri ve örnek sayfa. Bağlama özgü bilgi (yurt dışı, ikinci el, sponsorlu, stok, fiyat
düşüşü) korunur; bağımsız ikinci bir kart tasarımı açılmaz.

- Standart ızgarada görsel 1:1. Keşfet, ana sayfa ve sohbet masonry'sinde doğal oran korunur.
- Keşfet'te tek mağazalı üründe de "1 mağaza" yazılır. Marka, mevcut sorguya birleştirmeyle alınır.
- Marka yoksa satırı açılmaz; menü adın ilk satırının sağında durur.
- İstisnalar sürer: Alarmlarım satır listesi, trend koleksiyon kartları, Keşfet ve Fiyatı Düşenler'de
  favori olmaması, karşılaştırma tabloları ve kapanmış sohbet turundaki küçük görseller.

Geçiş aşamalıdır. Henüz taşınmamış yüzeyler `quiet={false}` ile eski düzende kalır; hepsi taşınınca
eski düzen ve bu çıkış silinir (`product-card-standard.test.ts`).

## Gerekçe

Altı yüzeyde beş ayrı kart yapısı vardı; ad, fiyat ve mağazanın sırası her birinde farklıydı ve
aramada ad tek satıra kesiliyordu.

## Reddedilen

- "Fiyat Etiketi" ve "Düşüş Şeridi" alternatifleri: daha yoğun; lime olmadan ikincisinin ayırt
  edici öğesi zayıf kalıyor.
- Keşfet ve Fiyatı Düşenler'e favori eklemek: kayıt durumu o yüzeylerin verisinde yok, backend
  değişikliği gerektirir.
- Renk etiketini başlıktan tahmin etmek: veri değil, tahmin olur.
