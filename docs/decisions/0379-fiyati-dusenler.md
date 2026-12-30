# 0379 — Fiyatı Düşenler: gözlenen fiyat düşüşü

**Tarih:** 30 Aralık 2026 · **Durum:** kabul edildi (kullanıcı).

## Karar

- `/fiyati-dusenler` yalnız **bizim gözlemlediğimiz** düşüşü gösterir. Mağazanın liste fiyatı hiçbir
  hesaba girmez. `/firsatlar` olduğu gibi kalır (yönlendirme yok).
- Gözlem: doğrulanmış gün (Europe/Istanbul). Eksik gün doldurulmaz. TL tarayıcı kaynaklarında
  `catalog_intake_record` (kayıt başına gerçek zaman), feed kaynaklarında `price_point`.
  `price_point` tarayıcı kaynaklarında kullanılmaz: birleştirme koşudaki tüm satırlara tek zaman yazar.
- Referans: düşüş başlangıcından önceki 30 günde en az 7 doğrulanmış gün varsa medyan
  (`median`), yoksa düşüşten önceki son doğrulanmış gün (`previous`, "Önceki gözleme göre").
  Geçiş kendiliğindendir.
- Şartlar: aynı teklif (mağaza ürün kodu) ve biliniyorsa aynı varyant/satıcı; %15–%85 düşüş;
  düşüş son 7 günde başlamış ve sürüyor; TL için en fazla 24, yurt dışı için 48 saatlik fiyat;
  stok dışı, pasif, yayınlanmamış, kategorisiz ve hassas ürün yok.
- TL bölümleri kategori satırlarıdır. TRY dışı teklifler yalnız "Yurt Dışı Fırsatları" bölümünde,
  sayfanın sonunda ve sınırlı sayıda gösterilir; para birimleri karşılaştırılmaz (karar 0127).
- İstek yolu yalnız `price_drop` okur (15 dk önbellek).

## Sınırlar

Hepsiburada toplaması satıcı ve varyant kaydetmez; kartta "aynı satıcı" iddiası yoktur. Trendyol ve
N11 stok toplamaz. TL bölümü ancak toplama düzenli koştukça dolar; 30 Aralık ölçümünde uygun TL
ürünü yoktu.

## Reddedilen alternatifler

- `product_price_stats`'ı zamanlamak: tüm ürünleri sayfalar ve teklif/para birimi ayrımı yoktur.
- Eksik günleri son fiyatla doldurmak: doğrulanmamış günü gözlem saymak olur.
- Ayrı kategori özet tablosu: tazelik süzgeci okuma anında uygulandığından özet bayatlar.
