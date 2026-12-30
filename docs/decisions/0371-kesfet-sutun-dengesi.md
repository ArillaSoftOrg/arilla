# 0371 — Keşfet: bölüm sonu sütun boşluklarını yedek ürünlerle kapatma

**Karar.** `/kesfet` bölümleri (Senin için, Bugün öne çıkanlar, Kullanıcıların bulduğu) artık yalnız 12/20 ürünle
sınırlı değildir. Her bölüme, KENDİ kaynağından en çok 14 gizli yedek ürün eklenir (`getDiscoveryReserve`;
kişisel akış için `getPersonalizedDiscovery` fazlası). Yedeklerin görseli indirilmez (`hidden`). `MasonryGrid`
`balance` kipi (karar 0264'ün `fill`inden ayrı; ana sayfa ve sohbet değişmez) yedeklerden yalnız en uzun ve en kısa
sütun arasındaki farkı azaltan küçük bir altküme açar (`masonry-balance.ts`).

**Kurallar.**
- Uygunluk: yedek, bölümüyle aynı kaynaktan (seçilmiş havuz / organik / kişisel) ve aynı uygunlukla gelir; ek olarak
  yayında, görselli, fiyatlı, stokta, keşfe açık kategori. Bölümler karışmaz (kural 11); görünen ya da başka yedekle
  tekrar eden ürün yok (`KesfetView`); kaynak yetmezse yedek azalır, kural gevşemez.
- Seçim: aday görselleri gizliyken düşük öncelikle ve 4'erli gruplarla (4 → 8 → 12; fark 60 px altına inmedikçe sonraki grup) yüklenir, gerçek kart yükseklikleriyle altküme aranır;
  hedef farkı 40 px altına indiren EN AZ eklemeli altküme (yoksa farkı en çok düşüren); en uzun sütun en çok ~1,6 kart
  uzar, geçiş başına ≤10 kart. Yalnız son açılan karttan SONRAKİ yedekler aday (eklenenler hep sütun ucuna düşer,
  mevcut kartlar kaymaz). Kırık görselli yedek hiç gösterilmez. Doğal oran ve kart tasarımı değişmez.
- Zamanlama (kayma yok, karar 0365 korunur): sayfa gösterilmeden önce yalnız sonu ilk ekrana sığan ızgara
  (en çok 0,5 sn beklenir); gösterildikten sonra yalnız sonu ekranın dışında ve 2,5 ekran içinde olan ızgara. Veri tasarrufu ya da 2g bağlantıda dengeleme yapılmaz.
  Sonu ekrandayken kart eklenmez. Çok hızlı kaydırmada yedek yetişmezse boşluk kalabilir, kayma olmaz.
- Çekirdek: `getPersonalizedDiscovery`/`getHomepageProducts` üst sınırı 20 → 40 (varsayılan çağrılar aynı).

## Ölçüm (yerel, sentetik kart oranları, açık/koyu aynı)
Sütun farkı (px) önce → sonra, ana ızgara / organik ızgara: 320: 49→18 / 200→18; 390: 47→6 / 223→22; 768: 163→24 /
74→38; 1024: 373→21 / 323→44; 1440 ve 1710: 245→97 / 306→115. Eklenen ürün: 1–8. CLS 0, LCP farkı gürültü içinde.

## Ağ yükü (yerel, gerçek ürünler, ~30 KB/görsel varsayımı; tam kaydırma)
Kullanılmayan yedek görsel: 390 px 1–2 adet (30–60 KB, toplam görselin ≈%3'ü); 1024 px 10–17 (300–510 KB, ≈%15–26); 1440 px 14 (≈420 KB, ≈%22).
Yedek görsel, kaydırmadan önce (ilk yüklemede) yalnız sonu ilk 2,5 ekrana giren ızgaralar için istenir. Ana sayfa, sohbet ve
mobil API çağrıları (12/20) bu karardan etkilenmez; üst sınır 40 yalnızca `LIMIT`'i değiştirir (önek testi, süre eşit).

## Reddedilen
- Havuzu büyütüp `fill` ile ızgarayı büyütmek (sınırsız büyüme; ana sayfa davranışı).
- Yüksekliği tahminle seçmek (görsel oranı veride yok; ölçüm tutmadı) ya da şemaya görsel boyutu eklemek (migration, ayrı iş).
- İlgisiz katalogdan doldurmak.
