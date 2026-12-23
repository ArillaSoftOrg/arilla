# 0287 — Ana sayfa Keşfet: Trendler başlığı ve footer'a yumuşak geçiş

## Karar

- Keşfet başlığı Trendler ile aynı editoryal stili kullanır (aynı serif italik başlık, ortalı;
  altında "İlgini çekebilecek ürünler" ve açıklama). Yeni font/tipografi sistemi yoktur.
- Masonry (karar 0254, 0264) olduğu gibi kalır; ürün sayısı sınırlanmaz.
- Bölüm sonu: en kısa sütunun bittiği yerden sayfa zeminine (`--paper`) solan, 140–220 px'lik bir
  geçiş. Daha uzun sütunların kart üstleri geçişin altında kısmen görünür. Yükseklik gerçek kart
  ölçülerinden hesaplanır (`home-discover-fade.ts`). Geçişin altında kalan kartlar `inert`tir.
  Ortada kapsül "Daha fazla keşfet" bağlantısı `/kesfet`e gider; ok hareketi reduced-motion'a uyar.
- Yeterli kart yoksa (her sütunda kart yok ya da iki satırdan az) gradient üretilmez; bağlantı
  ızgaranın altında düz durur. Footer ile geçiş sonu arası 40–64 px.
- Tek mağazalı ürün kartlarında "1 mağaza" ibaresi gösterilmez (`discovery-adapter.ts`).

## Gerekçe

Keşfet başlığı ile Trendler arasında tutarlı hiyerarşi; ürün akışının footer'a sert bir kesmeyle
değil, "devamı var" hissiyle bitmesi. Sohbet sonuçlarındaki ölçüye dayalı önizleme yaklaşımı (0282)
yeniden kullanıldı, ama burada kırpma sütun bazlıdır.

## Reddedilen

- Sabit piksel yükseklikli gradient: kart ölçülerine ve duyarlı sütun sayısına uymaz.
- Havuzu kırpıp kartları eşit yüksekliğe getirmek: görsel oranını bozar, masonry amacına aykırı.
