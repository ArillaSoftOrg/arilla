# 0224 — Hepsiburada: kategori sayfası hedefleme ve barkod (TASLAK)

**Tarih:** 29 Kasım 2026
**Durum:** Taslak, onay bekliyor. Kod, migration ve üretim değişikliği YOK. Hepsiburada'ya istek
atılmadı. Migration numarası (0122) yalnız ayrıldı, yazılmadı.
**İlişkili:** 0117 (`/ara` toplayıcısı), 0124 §7 (ürün sayfası kapsam dışı), 0144 / migration 0099
(HB sitemap kategori referansı), 0153 (Trendyol ağacı), 0157 (alt kategori ölçümü), 0220 (barkod,
tazelik), 0221 (Trendyol barkodu).

## Soru

Kullanıcı (29 Kasım 2026): HB ürünleri kategorili ve barkodlu gelebiliyorsa öyle alınsın. Hedef:
laptop / masaüstü / oyuncu bilgisayarı / mini PC.

## Bulgular (depodaki kanıt)

| Alan | `/ara?q=` liste sayfası | Ürün sayfası | Kanıt |
|---|---|---|---|
| Kategori | **Yok.** ItemList öğelerinde yalnız `name`, `url`, `image`, `offers.*` | Doğrulanmadı | Arşiv `research/hepsiburada-archive` (f9d5a47) README §2.4; liste fasedi (`AllCategories.CategoryId`) yalnız üst düzey, "zayıf kanıt" |
| Barkod | **Yok** (liste) | Var: JSON-LD `gtin` ve varyant `barcode`; 16 üründen 13 geçerli | Aynı arşiv §2.6 ve §3 |

- Depoda kayıtlı **gerçek HB sayfa örneği yok** (0117 "Açık işler"). `extract-hepsiburada.ts` 0220'den
  beri öğede `gtin*`/`category` varsa okur; arşiv bulgusuna göre liste bunları taşımaz, bu yüzden boş
  kalması beklenir. Üretimde 2.017 HB teklifinde `category_raw` ve barkod 0 (0220 öncesi kodla
  toplanmış; tek başına kanıt değildir).
- Sonuç: `/ara` verisinden kategori ya da barkod **alınamaz**; çıkarıcıya eklenecek alan yoktur.
  Uydurma alan adı eklenmez.
- Karşılaştırma: Trendyol kayıtlı gerçek örneklerinde (`fixtures/listing-cat1.json`,
  `iphone-857296094.json`, `samba-813659620.json`) `category: {id, name, hierarchy}` hem liste hem
  ürün sayfasında, `winnerVariant.barcode` ürün sayfasında vardır. Barkod zaten okunuyor ve testli
  (0221). Kategori kimliği `external_category(source='trendyol')` ile aynı ad alanındadır (5473,
  975 doğrulandı) ama bugün yalnız ad (`category.name`) taşınıyor.

## Önerilen seçenekler (en küçük güvenli sırayla)

### A. HB kategori: hedeften kategori (sayfadan değil)

1. Koşu hedefi, sorgu yerine 0099'daki `quality = 'valid'` bir kategori sayfası olabilir:
   `https://www.hepsiburada.com/<slug>-c-<id>` (+ sayfalama). Yalnız yönetici seçer; aday liste
   bilgisayar için: 98, 95583, 34, 95582, 111001, 409.
2. Kayıt kategorisi **hedefin kendisidir** (`category_raw = 'hepsiburada_sitemap:<id>'`); sayfadan
   kategori okunmaz, uydurulmaz. Ürün birden çok kategoride görünürse ilk görülen kalır.
3. Eşleme: 0099 hiyerarşisizdir (0144); otomatik eşleme yok. Bilgisayar kategorileri için insan
   onaylı küçük köprü (`external_category_map`, migration 0122): 34→`.../masaustu-bilgisayarlar`
   (3156; 0144 ad adayı Trendyol 5339 ile aynı), 98→`.../dizustu-bilgisayarlar` (3155),
   95583→`.../oyuncu-dizustu-bilgisayari` (3487), 95582→`.../oyuncu-masaustu-bilgisayari` (3488),
   111001→`.../mini-masaustu-bilgisayar` (3913). 409 belirsiz; eşlenmez.
4. Ürüne yazım: yalnız `category_id IS NULL` ürünlerde, eski değerle koşullu (0161 `parent_apply`
   kuralı), `product_classification` izi ile, geri alınabilir.

**Sınırlar / bilinmeyenler:**
- Kategori sayfasının `/ara` ile aynı `reduxStore` yapısını taşıdığı **doğrulanmadı**. İlk koşu tek
  sayfalık pilot olmalı; sayfa kaydedilip fixture yapılmadan çıkarıcı bağlanmaz. Yapı yoksa koşu
  mevcut kuralla durur (engel sayılmaz, yeniden deneme yok).
- CSP (`connect-src https://www.hepsiburada.com`) aynı kökendir; değişiklik gerekmez. Kategori
  sayfasının CORS başlığı **doğrulanmadı** (arşiv yalnız `/ara`'yı ölçtü). CORS yoksa seçenek
  düşer; aşılmaz.
- Kota/aralık/bütçe değişmez (0124, 0119).

### B. HB barkod: ürün sayfası okuma

- Ürün başına +1 istek. 5.000 laptop ≈ 5.000 istek (günlük 20.000 / aylık 60.000 tavan içinde,
  ama `/ara`'nın ~25 katı maliyet).
- `extract-product-page.ts` gerçek örnekle doğrulanmadı (0117 §9). 0124 §7 ürün sayfasını kapsam
  dışı tutar: bu kararın onayı o maddeyi değiştirir.
- Öneri: yalnız barkodu olmayan, yayınlanmış ürünler için 20 ürünlük pilot; `gtin` yalnız
  `identity_policy.classify_gtin` `valid` ise (0220 hattı).

### C. Trendyol kategori kimliği (ayrı küçük PR)

- Çıkarıcı `category.id`'yi de taşır; birleştirme `external_category_map(source='trendyol')` ile
  kesin kategoriye çevirir (0153 ağacı zaten üretimde). Sayfada zaten olan alan; ek istek yok.

## Reddedilen

| Alternatif | Neden değil |
|---|---|
| `/ara` liste fasedinden kategori | Yalnız üst düzey ve öğeye bağlı değil (arşiv) |
| Başlıktan kategori tahmini ile HB kategori yazmak | Kaynak kategorisi değil; 0157 alt kategori ölçümü %56 yanlış |
| 0099'u otomatik ad eşlemesiyle ağaca bağlamak | Hiyerarşisiz kaynak; 0144 otomatik eşlemeyi yasaklar |
| Sunucudan/VPS'ten kategori sayfası çekmek | 0117 §1: erişim engelini aşmak olur |

## Onay gerektirenler

1. A için: tek sayfalık pilot (kullanıcı, tarayıcıda) → fixture → kod PR → migration 0122.
2. B için: 0124 §7 değişikliği ve pilot boyutu.
3. Barkodun izin kapsamı (0221 §C açık sorusu HB için de geçerli).
