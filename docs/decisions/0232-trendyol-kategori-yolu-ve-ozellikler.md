# 0232 — Trendyol: kategori yolu ve ürün özellikleri

**Tarih:** 1 Aralık 2026 · **Durum:** kabul edildi (kullanıcı isteği ve onayı). Kod ve migration 0127 bu
kararla birlikte; eklenti **değişmedi** (veri zaten sayfadaki veri paketinde).
**İlişkili:** 0118 (yönetici tarayıcısı toplaması, okunan alanlar), 0130 (`listing_only`), 0221
(Trendyol kaynağı), `docs/trendyol-toplama-isletim.md`.

## Bağlam

0118'in "okunan" listesi kategori yolunu ve ürün özelliklerini içermiyordu. Çıkarıcı yalnızca
kategorinin SON adını (`category.name`, örn. "Mini Masaüstü Bilgisayar") okuyordu; ürün sayfasındaki
özellik tablosu (işlemci, RAM, depolama, ekran kartı, garanti...) hiç okunmuyordu. Oysa ikisi de
sayfanın veri paketinde hazırdı (ek istek yok):

- `product.webCategoryTree`: kullanıcının gördüğü gezinti yolu (Elektronik › Bilgisayar&Tablet ›
  Bilgisayar › Mini Masaüstü Bilgisayar); kimlikleri liste adreslerindeki `c<id>` ile aynı.
- `product.category.hierarchy`: Trendyol'un iç sınıflaması ("Elektronik/Bilgisayar Grubu/…").
- `product.attributes`: anahtar-değer özellik tablosu (örnek üründe 21 satır).

## Karar

1. **Kategori yolu okunur.** `category_raw` artık "Üst > Alt > …" yoludur (ürün sayfasında). Öncelik:
   `webCategoryTree` (en üstten, `level` sıralı) → `category.hierarchy` → son ad. Liste kartı yalnızca
   son adı taşır (kartta yol yok) ve olduğu gibi kalır. Yol, mevcut `offer.category_raw` ve kategori
   eşleme hattından değişiklik gerektirmeden geçer (AliExpress ile aynı biçim).
2. **Ürün özellikleri okunur ve SAKLANIR.** `catalog_intake_record.attributes` (JSONB, migration 0127;
   anahtar → metin, ≤ 40 çift, anahtar ≤ 80 ve değer ≤ 200 karakter, ≤ 8 KB). Python birleştirme bunu
   `offer.attributes_raw.specs` (nesne) olarak yazar (`keep_object_params`, 100 karakter kırpması yok).
   Yalnız ürün sayfasında vardır; liste kartında yoktur. Özellik yoksa alan hiç yazılmaz.
3. **Özellikler satıcı beyanıdır, güvenilir DEĞİLDİR.** Gerçek örnek: başlık "64GB 1TB SSD" derken
   özellik tablosu "RAM: 1 GB, SSD: SSD Yok". Bu nedenle özellikler fiyat, kimlik, eşleştirme ya da
   görüntülenen ürün bilgisi kararı VERMEZ; şimdilik yalnız saklanır. Tüketimi (filtre, karşılaştırma,
   eşleştirme kanıtı) ayrı karardır ve başlıkla çelişkiyi kalite işareti olarak ele almalıdır
   (çelişkide başlığa öncelik).
4. **Kapsam notu (0118 "Okunan" listesi genişler):** kategori yolu ve özellik tablosu eklenir; panel metni
   güncellendi. Bunlar herkese açık ürün bilgisidir, kişisel veri değildir. Trendyol yazılı izninin bu
   alanları kapsadığı **kullanıcı beyanıdır** (belgeler sistemde yok, bağımsız doğrulanmadı).

## Bu kararın yapmadıkları (sıradaki işler)

- Trendyol kategori yolunu bizim kategorimize eşleyen `category_source_map` kayıtlarını üretmek.
- Özellikleri aramada/filtrede/karşılaştırmada kullanmak; başlık–özellik çelişki işareti.
- Liste adreslerine "bu liste hangi kategori" bilgisi (liste kartında yol olmadığı için).
- İki aşamalı toplama: liste turu (geniş, fiyat) + ürün sayfası turu (barkod, özellik, yol) yalnız
  gerekli ürünlere; veritabanından otomatik "zenginleştirme" şablonu.
- Sayfa bazlı atlama (tek bozuk sayfa tüm koşuyu durdurmasın) ve koşu sonu alan kapsama oranı.

## Doğrulama

`extract-trendyol.test.ts` (yol önceliği, özellik süzme/üst sınır, doğrulayıcı), Python
`test_urun_ozellikleri_ve_kategori_yolu_teklife_gecer`. Üretimde ilk ürün sayfası koşusundan sonra
`catalog_intake_record.attributes` ve `offer.attributes_raw->'specs'` doluluğuna bakılmalıdır.
