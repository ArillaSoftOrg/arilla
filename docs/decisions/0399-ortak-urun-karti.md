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

`ProductCard`'ın `quiet` varyantı bu standarttır; `quiet` olmayan yüzeyler (trend, ürün sayfası
alternatifleri vb.) bu kararın kapsamı dışındadır.

## Gerekçe

Altı yüzeyde beş ayrı kart yapısı vardı; ad, fiyat ve mağazanın sırası her birinde farklıydı ve
aramada ad tek satıra kesiliyordu.

## Reddedilen

- "Fiyat Etiketi" ve "Düşüş Şeridi" alternatifleri: daha yoğun; lime olmadan ikincisinin ayırt
  edici öğesi zayıf kalıyor.
- Keşfet ve Fiyatı Düşenler'e favori eklemek: kayıt durumu o yüzeylerin verisinde yok, backend
  değişikliği gerektirir.
- Renk etiketini başlıktan tahmin etmek: veri değil, tahmin olur.
