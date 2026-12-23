# 0286 — Trendyol: izinli zengin ürün bilgisi ve anlık görüntü

**Tarih:** 12 Aralık 2026 · **Durum:** kabul edildi (kullanıcı isteği ve onayı; açıklama sekmesi tıklaması
için açık izin). Eklenti 0.9.0, migration 0142.
**İlişkili:** 0118 (kapsam), 0232 (kategori yolu ve özellikler), 0143/0153 (kategori ağacı), 0244 (korumalar).

## Bağlam

Çıkarıcı yalnızca bir ürünün fiyat/ad/görsel/marka adı/düz özellik tablosunu taşıyordu. Üç gerçek ürün
sayfasında (telefon, çok bedenli jean, laptop) kaynağın çok daha fazlasını taşıdığı ölçüldü; bunlar
ingestion sırasında kayboluyordu:

| Kayıp | Kaynak yolu | Not |
| --- | --- | --- |
| Kategori kimlik zinciri | `product.categoryTree[{id,name,parent}]` | **3.867'lik entegrasyon ağıyla birebir eşleşir** (üç üründe de yaprak ve `pathIds` aynı) |
| Web kategorisi | `product.webCategoryTree[]` | Sitenin gezinti kategorisi; kimlikleri entegrasyon ağacında YOKTUR, adları farklıdır (çıkarıcı bunu tercih ediyordu) |
| Marka kimlikleri | `product.brand.id`, `product.webBrand.{id,url}` | İki ayrı kimlik uzayı |
| `productCode`, `productGroupId` | `product.*` | `productCode` kategoriye göre model adı ya da üretici kodu; MPN DEĞİLDİR |
| Özellik kimlikleri | `product.attributes[].{key.id,value.id,type,typeId,isStarred,searchable}` | `isStarred` = sayfadaki "Öne Çıkan Özellikler"; `searchable` anlamı doğrulanmadı |
| Varyantlar ve ham barkodlar | `product.variants[]` | Jeanda 13 beden, her biri kendi barkodu; ham barkod GTIN varsayılmaz |
| Satıcı açıklaması | DOM `.content-description-content` | Gömülü JSON'da YOK; istemci tarafında basılır, "Ürün Açıklaması" sekmesi seçilince görünür |

Ölçümün diğer sonuçları: `key.id` kategoriler arasında aynı özelliğe aynıdır (Ekran Boyutu, Menşei, Garanti,
Renk); aynı kavram bazı kategorilerde farklı `key.id` taşır (RAM) ama aynı `typeId`'yi paylaşır, `typeId` ise tek
başına eşsiz değildir. `key.id` sayıları kategori kimlikleriyle çakışabilir (ayrı isim uzayları). JSON-LD bazı
sayfalarda yalnız `WebPage`dır ve `color` alanı yanlış değer taşıyabilir; güvenilir kaynak gömülü `product`tır.
JSON-LD/meta açıklaması sabit şablondur; Trendyol SEO metni ("... Nedir?") satıcıya ait değildir.

## Karar

1. **İzinli alt küme çıkarılır** (`extract-trendyol-rich.ts`): kimlikler, kategori/web kategori zincirleri, marka
   kimlikleri, `productCode`, `productGroupId`, tam özellik satırları (kimlikleriyle), varyantlar + ham barkodlar
   (GTIN yalnız GS1 kontrolü geçerse ayrı alanda), `slicingAttributes`, satıcı açıklaması. Tüm `product` JSON'u
   saklanmaz. Satıcı, diğer teklifler, stok, yorumlar ve kişisel veriler hiç okunmaz. Her alanın kaynak yolu
   `RICH_SOURCE_PATHS`'tadır (veri kökeni).
2. **Kategori ilişkisi `categoryTree` ile kurulur** (`category_external_id`, `category_id_path` →
   `external_category`); `webCategoryTree` ayrı alanda yardımcı bilgi olarak kalır. Mevcut `category_raw` davranışı
   (0232) değişmez.
3. **Ham + normalize ayrı, kökenli, yalnız eklenir:** yeni tablo `source_product_snapshot` (migration 0142), koşu
   başına bir satır: kaynağa yakın satırlar (`attributes`, `variants`) ve türetilmiş skalerler birlikte;
   `extractor_version`, `rule_version`, `content_hash`, `observed_at`. UPDATE/DELETE/TRUNCATE uygulama rolünden
   kaldırılır. `catalog_intake_record` ve Python birleştirme DEĞİŞMEZ.
4. **Sunucu istemciye güvenmez:** `parseTrendyolRich` her alanı yeniden doğrular (boyut, tür, ≤80 özellik, ≤60
   varyant, ≤8.000 karakter açıklama, ≤48 KB); GTIN istemciden alınmaz, yeniden hesaplanır. Geçersiz zengin bilgi
   yalnız atılır, kayıt reddedilmez.
5. **Başlık otomatik doğru kabul edilmez:** `consistencyFlags` kural tabanlı ve dardır (SSD ve RAM kapasitesi, ekran
   inci, temel renk). Çelişki yalnız BAYRAK olarak, iki değerle (`title_value`, `spec_value`) saklanır; hiçbir alan
   silinmez ya da üstün sayılmaz. Emin olunamayan durumda bayrak üretilmez (ör. RAM başlıkta adı geçmiyorsa).
6. **Açıklama okuma izni (kullanıcı, 12 Aralık 2026):** yalnız yöneticinin açık Trendyol ürün sayfasında,
   "Ürün Açıklaması" sekmesine TEK tıklama; sekmelerin oluşması için yer tutucuya tek kaydırma. Başka tıklama,
   gezinme ya da form yoktur. Sayfanın kendi yüklemesi dışında ek ağ isteği atılmaz (eklenti denetimi hâlâ
   `fetch`/XHR yasaklar). 0118'in "tıklamaz" kuralı yalnız bu sekme için gevşer. Sekme yoksa (açıklama yok)
   hiçbir şey tıklanmaz. `hasHtmlContent` bir ipucudur, garanti değil.

## Kapsam dışı / sonraki işler

- Açıklama ↔ özellik anlamsal çelişkisi (ör. açıklama "ne çok dar ne çok bol", özellik "Loose"): ayrı iş.
- Özellik kimlik sözlüğü ve kavram eşlemesi (`typeId` ipucu): türetilmiş tablo olarak sonra.
- Zengin bilginin arama, eşleştirme ya da gösterimde tüketimi (başlık–özellik çelişkisinde bayrak gözetilir).
- Satıcı açıklaması hukuki kapsamı: yazılı izin belgeleri sistemde yok (0118 §kullanıcı beyanı); açıklama metni
  yalnız saklanır, kullanıcıya gösterilmez.
- Kırpılmış kayıtlı örnekler yeterli değildi; üç canlı sayfa ölçümü örneklem küçüktür (giyim, elektronik).

## Reddedilen

- Tüm `product` JSON'unu saklamak (satıcı/stok alanları dahil, izin kapsamı dışı).
- Başlığı çelişkide otomatik doğru saymak ya da özelliği silmek.
- `productCode`'u MPN, ham barkodu GTIN saymak.
- `webCategoryTree`'yi kategori ilişkisi için kullanmak (ağda yok).
- Ek ağ isteğiyle açıklama çekmek (izin kapsamı dışı).

> Numara notu: bu karar ilk olarak 0285 adıyla birleşti; aynı numara başka bir karara da verildiğinden 0286 olarak yeniden adlandırıldı. Uygulanmış migration 0142 dosyasındaki yorum satırı "0285" der (değiştirilmedi).
