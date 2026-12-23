# 0296 — Marka kimliği: kaynak markası ile kanonik marka ayrımı (Product Identity Engine, 1. aşama)

**Tarih:** 13 Aralık 2026 · **Durum:** kabul edildi (kod, migration 0146). **Üretime marka YAZILMADI; model çağrısı,
toplama, toplu backfill ve embedding yok.** Kapsam dışı: model ve varyant normalizasyonu.
**İlişkili:** 0209 (marka bağlama), 0133 (sınıflandırma), 0286 (snapshot).

## Mevcut durum (üretim, salt okunur, 13 Aralık 2026)
`brand` 1.905 satır, 1.904 farklı `name_norm` (**1 anahtarda iki kanonik satır = belirsiz**). Trendyol: 2.743
tekliften 2.743'ünde `brand_raw` dolu; 2.734 üründen 2.731'inde `brand_id` dolu. 31 referans ürün: hepsinde
`brand.id` var, 28'inde `webBrand.id`; 31'inin 31'i `product.brand_id` ile bağlı, dayanak `source`. Kaynak
marka kimliği (`brand.id`/`webBrand.id`) snapshot'ta duruyor ama **hiçbir yerde kanonik markaya bağlı değildi**:
bağlama yalnız ham ada bakıyor ve izi (kimlik, dayanak, sürüm, kanıt) saklamıyordu.

## Karar
1. **Yeni paralel marka sistemi YOK.** `brand` kanonik markadır; `brands.brand_key/clean_source_brand/
   find_title_brand` ve `brand_link.BrandIndex/is_seller_like` aynen kullanılır. Eklenenler (migration 0146, yalnız ekleme):
   `source_brand` (mağaza marka kimliği → kanonik `brand`; durum `linked | unlinked | ambiguous | junk | seller |
   conflict`, dayanak `name_key | alias | manual | none`, kanıt JSON, çözümleyici sürümü) ve `brand_alias`
   (insan onaylı takma ad; mağazaya özel ya da genel; yalnız `approved` uygulanır).
2. **Kaynak markası öncelikli kanıt, mutlak değil:** ad temizlenir (boş/"No Brand"/mağaza adı/satıcı benzeri elenir),
   `brand_key` (aksansız, küçük harf, yalnız harf/rakam; Türkçe İ/ı, noktalama, tipografik kesme) ile tam eşleşirse
   bağlanır. Bulanık eşleşme yok. Eşleşme yoksa `unlinked` (marka AÇILMAZ); aynı anahtara birden çok kanonik satır
   `ambiguous` (BİRLEŞTİRİLMEZ); takma ad belirsizliği yalnız insan onayıyla çözer.
3. **Çelişki:** aynı kaynak kimliği farklı markaya/ada ya da farklı vitrin kimliğine (`webBrand.id`) giderse
   `conflict`, `brand_id` NULL. Aynı kimlik farklı yazımlarla aynı markaya giderse çelişki değildir.
4. **Başlık tek başına yeterli değildir:** başlıktaki marka hiçbir zaman bağlantı üretmez; yalnız kanıt olarak
   saklanır (`title_brand`, kaynakla `title_disagrees`, kaynak çöp/eşleşmezse `title_only_not_linked`).
5. **Ürün markası ≠ uyumluluk markası:** "… için / for X" başlıkta uyumluluk markasıdır (`compatibility_brands`);
   ürün markası sayılmaz. Bugünkü `product.brand_id` ile uyuşmazlık `product_brand_differs` bayrağıdır;
   `product.brand_id` DEĞİŞTİRİLMEZ.
6. **Sürüm ve geri alma:** `resolver_version` her satırda; `undo --resolver-version N` yalnız o sürümün otomatik
   satırlarını siler, insan (`manual`) satırı ezilmez ve silinmez. Yazma yalnız yerel veritabanında
   (`--confirm --local-only`); üretimde yalnız `report` (salt okunur).
7. **Çok mağaza:** `source_brand` PK `(source, source_brand_id)`, `brand_alias.source` mağazaya özel/genel; başka
   mağaza yalnız gözlem okuyucusunu ekler, tablo ve çözümleyici değişmez.

## Reddedilen alternatifler
- `brand` tablosuna kaynak kimliği kolonu: tek marka, çok mağaza/çok kimlik; sıcak ve paylaşılan tablo.
- Başlıktan marka çıkarıp bağlamak: taklit/uyumluluk riski (0133 kararı).
- Bulanık/benzerlik eşleşmesi ile otomatik birleştirme: yanlış birleştirme geri alınamaz derecede pahalıdır.

## Güncelleme (13 Aralık 2026): kapsamlı üretim yazımı
Yazma kilidi genel olarak kaldırılmadı. `brand-identity apply --confirm --allow-production --limit N` yalnız
küçük referans kümesi içindir: `--limit` ve yazılan marka kimliği en fazla 50 (`PRODUCTION_MAX_BRANDS`), yalnız
`source_brand`a yazar (`product.brand_id`, `brand` değişmez), `--local-only` ile birlikte verilemez; `undo
--allow-production` da en fazla 50 otomatik satır siler ve `manual` satıra dokunmaz. 31 referans üründeki 27
doğrulanmış bağlantı bu yolla kaydedildi.
