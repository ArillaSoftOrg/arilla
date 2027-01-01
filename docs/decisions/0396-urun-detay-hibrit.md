# 0396 — Ürün detay sayfası: hibrit düzen

**Tarih:** 31 Aralık 2026. **Durum:** Tasarım kullanıcı onaylı; yayın onayı ayrı.

## Karar

- Karar sütunlu düzen (geniş galeri + dar sütun). Tek ilanlı üründe karşılaştırma bölümü yoktur.
- İki ve üzeri ilanda mağaza listesi tablo hizasına geçer: fark sütunu vurgulanan teklife göredir;
  seçim yapılmamış varyant modunda fark yazılmaz (farklı boyutlar kıyaslanmaz).
- Sayım "mağaza ilanı" olarak yazılır: aynı mağazanın iki ilanı iki mağaza sayılmaz.
- Mobil sabit çubuk, sayfadaki birincil çıkış ekranda tam görünürken gizlenir; diğer durumlarda
  (ilk ekran dahil) görünür. Yeri akışta ayrılır, görünmesi yerleşimi kaydırmaz. Betik kapalıysa
  hep görünür. Onaylı maket çubuğu ilk ekranda gizliyordu; gerçek sayfada sayfadaki düğme ilk
  ekrana sığmadığı için bu, ilk ekranı mağaza çıkışsız bırakıyordu.
- 768 px altında küçük resim şeridi yoktur; kaydırma, sayaç ve tam ekran görüntüleyici kalır.
- Eski gözlem uyarısı `--warning` rengindedir (`--alert` hata ve yıkıcı eylem içindir).

## Gerekçe

Kullanıcı ilk ekranda fiyatı ve mağaza çıkışını görmeli; sabit çubuk aynı düğmeyi tekrarlayıp
içeriği örtmemeli. Karşılaştırma ancak karşılaştıracak ikinci ilan varken anlamlıdır.

## Sınırlar

- Tasarım maketindeki mağaza başına gözlem tarihi sütunu uygulanmadı: mevcut teklif verisi bu
  alanı sayfaya vermiyor ve bu iş sorgu/API değişikliği içermiyor.
- Maketteki fiyat cetveli ve "Gözlemler" listesi kapsam dışıdır; fiyat geçmişi bileşeni aynıdır.
- 2026-12-31 örneklemesinde canlı katalogda birden çok ilanlı ürün sayfası görülmedi; tablo,
  eşleştirme ilerledikçe görünür olur.

## Reddedilen alternatifler

- Karşılaştırma masası (tabloyu tek ilanda da göstermek): tek satırlık tablo gereksiz yük.
- Vitrin ve açılır bölümler: sayfa uzuyor, en çok yeniden yapımı istiyor.

## Maket uyumu düzeltmesi (2 Ocak 2027)

İlk uygulama onaylı maketin karar sütunundaki ölçü ve sırayı tam taşımamıştı. Düzeltildi: eylem
satırı simgeli üç eşit yükseklikte kutu (1 : 1,5 : 1); mağaza, gözlem ve kargo satırı düğmeden önce;
karşılaştır bağlantısı düğmenin altında ortalı; başlık 22/28 px, fiyat 36 px; stokta yok kutusu nötr
zemin ve `--warning` başlık; mobil galeride nokta göstergesi; tablo sütunları mağaza, toplam, fark,
kargo/stok; bölüm başlıkları `--text-h3`; alternatifler 640 px üzerinde dörtlü; renk seçenekleri yatay.

Maketten ayrılanlar: fiyat geçmişi özeti ve "Fiyat geçmişini gör" (karar 0168) korunur; karar
sütununda komisyon cümlesi yoktur (2 Ocak'ta kaldırıldı); grafik bileşeni aynıdır (maketteki grafik
şemaydı); 768-1023 px küçük resimler kalır; renk seçeneğinde fiyat yoktur (veri yok); alternatif kartı
ortak `ProductCard` yayılımını izler.

Mobil ilk ekran (kullanıcı isteği, 2 Ocak): "Fiyat geçmişini gör" bağlantısı mağaza düğmesinin altında
karşılaştır bağlantısıyla aynı satırdadır; 768 px altında galeri yüksekliği `clamp(12rem, 32svh, 18.25rem)`.
Fiyat, gözlem, kargo ve güncellik satırları aynen durur.
