# 0275 — Sohbette tek karar noktası

> Karar 0348 ile değişti: araştırma cevabı artık bölüm bölüm yayımlanır.

## Sorun

Canlı denemede ürünler listelenip ardından kalkıyor ve yerine soru geliyordu; bilinen kategori, marka ve
bütçe yeniden soruluyordu. Neden: iki bağımsız karar verici. Yorumlayıcı turu ürün araması olarak
kapatıyor, arka plandaki araştırma planlayıcısı ise yalnız soru metnini görüp sonradan soru soruyordu.
Sorusu sohbet geçmişine de yazılmıyordu.

## Karar

- Araştırma adayı mesajda karar, tur kapanmadan, sohbetin tamamıyla verilir (`research/director.ts`):
  **soru**, **araştırma** ya da **düz arama**. Aynı çağrı planı üretir; motor yeniden planlamaz ve soru
  sormaz.
- Soru normal sohbet mesajıdır; o turda ürün gösterilmez. Seçenek vermek ve sayısı modele aittir
  (açık uçlu soru da olur), serbest cevap her zaman açıktır. Art arda en fazla 2 soru; atlanınca sorulmaz.
- Koşullar (tür, marka, bütçe, gereksinim) kayıtlıdır: modelin bu turda vermediği alan bilinen niyetten
  ya da konu aynıysa önceki araştırmadan gelir. Soru turunda da arama niyeti güncellenir.
- Model adı yoksa motor önce arar, adayları sonuçlardan seçer (`research/discover.ts`): ad sonuç
  metninde geçmeli ve istenen markaya ait olmalı; en fazla 4 model.
- Araştırma mesajında geçici ürün iskeleti ve genel sonuç bloğu yoktur; başarısızlıkta da yoktur,
  bunun yerine kaydedilen gerçek neden söylenir ve loglanır.
- Katalog kartları üst bütçeyi aşan teklifi göstermez.
- Kullanıcı adıyla hitap ve sabit giriş cümlesi kaldırıldı.

## Maliyet ve sınır

- Aday mesaj başına bir ek model çağrısı (ölçüm: 4–15 sn, yaklaşık 0,01 USD'den az), yanıttan önce.
  Bu, kural 1'e açık bir istisnadır (`CLAUDE.md`). Günlük araştırma tavanı aynıdır.
- Aday süzgeci ucuzdur: soru biçimi, bekleyen soru ya da sohbette açılmış araştırma konusu. Düz
  aramayla başlayan sohbet yönlendiriciye gitmez.
- Hızlı model (flash-lite) denendi: marka koşulunu düşürdü ve kategori uydurdu; kullanılmadı.
- Süren araştırmaya yeni koşul eklenirse ikinci koşu sırada çalışır; eskisi iptal edilmez (0273).
- Fiyat web'den alınmaz; bir modelin bütçeye uyduğu yalnız katalog kartıyla görülür.

## Reddedilenler

Yorumlayıcıya araştırma alanları eklemek (hızlı modelin kararı yetersiz); kategoriye özel soru kuralları;
sorunun arka plan koşusunda sorulup sonradan mesaja eklenmesi.
