# 0297 — Model ve varyant kimliği: kaynak üründen kimlik katmanlarının ayrılması (Product Identity Engine, 2. aşama)

**Tarih:** 13 Aralık 2026 · **Durum:** kabul edildi (kod, migration 0147). **Üretime yazım YOK** (yalnız salt okunur
rapor); model çağrısı, toplama, otomatik ürün birleştirme, toplu backfill ve embedding yok.
**İlişkili:** 0111 (kimlik düzeyleri), 0293 (özellik normalizasyonu), 0296 (marka kimliği), 0286 (snapshot).

## Mevcut altyapı (yeniden kullanıldı, yeni resolver/matching YOK)
`resolve/identity_policy` (GTIN sınıflandırma ve kısıtlı önekler, `mpn_norm`, eksen adları, `option_key`), `resolve/normalize`
(sürüm, hacim, model niteleyicileri, başlık jetonları), `classify.brands` (başlık markası, uyumluluk), `attributes`
(kategori farkındalıklı özellik normalizasyonu), `product.model_key`, `product_identity`, `canonical_variant`,
`offer_variant`. Eksik olan: bir kaynak ürünün kimlik KATMANLARINI ayrı, kanıtlı ve sürümlü tutan kayıt.

## Karar
Yeni tablo `source_product_identity` (migration 0147; PK `(source, external_id)`; yalnız ekleme; `product`,
`product_identity`, `canonical_variant` ve `offer` DEĞİŞMEZ; hiçbir ürün birleştirilmez). Saf çözümleyici
`resolve/model_identity.py`; okuma/rapor/yazma `resolve/model_identity_run.py`.
1. **Ürün ailesi:** `productGroupId` yalnız ipucu (`equality: "not_proven"`); aynı grup aynı ürün değildir.
2. **Model kodu:** `productCode` otomatik MPN SAYILMAZ. Dayanak: `candidate_title_confirmed` (başlıktaki kodla örtüşür,
   yalnız ADAY), `source_only`, `numeric_only` (yalnız rakam: sıra no/barkod benzeri, model kodu değil), `junk`,
   `title_only`. Hiçbir zaman "doğrulanmış MPN" yoktur; ham değer her zaman saklanır.
3. **Model sürümü:** başlık niteleyicileri + sürüm (`max+pro`, `v2`).
4. **Konfigürasyon (kategoriye göre kimlik belirleyen eksenler):** telefon depolama/RAM; bilgisayar işlemci/RAM/depolama/
   ekran/ekran kartı; parfüm hacim/konsantrasyon (EDP≠EDT); beyaz eşya kapasite. Değerler `attributes` normalizasyonundan
   (TB→GB vb.) ve `slicing`'den; eksen bulunamazsa `missing_axis:*` yazılır, TAHMİN EDİLMEZ. Aralık/sınır değerli eksen
   `approximate_axis:*` ile işaretlenir ve karşılaştırmada "farklı" kanıtı sayılmaz.
5. **Varyant eksenleri:** renk, beden (kimliği belirlemez, varyantı ayırır); her varyantın ham barkodu, doğrulanmış
   GTIN-14'ü (kısıtlı/geçersiz durumu ile), kaynak kodu (`itemNumber`) ve etiketi.
6. **Ana ürün / uyumluluk:** başlıktaki "… için/for X" cihazı uyumluluk hedefidir (`compatibility.devices`),
   ürün değildir.
7. **Karşılaştırma** (`compare`) etiket üretir, birleştirmez: aynı doğrulanmış GTIN → `same_variant`; farklı marka ya da farklı
   kimlik belirleyen eksen (donanım, hacim, konsantrasyon) → `different` (kod başlıkla doğrulanmış aynı koddaysa
   `same_model_different_configuration`); kod başlıkla doğrulanmış ve konfigürasyon aynı → `same_model` (renk varyant
   eksenidir); `productCode`/`productGroupId` tek başına `uncertain`.
8. **Durum:** `resolved` (doğrulanmış GTIN ya da başlıkla doğrulanmış kod, ve tüm belirleyen eksenler var), `partial`,
   `ambiguous` (aynı GTIN farklı varyantlarda). Belirsizlikler `uncertainties` listesinde; ham veri, kanıt ve
   `resolver_version` korunur. Yazma yalnız yerel (`--confirm --local-only`); geri alma `undo --resolver-version`.

## Kayıtlı 31 referans ürün (regresyon kilidi; gelişim kümesi, bağımsız doğrulama değil)
11 `resolved`, 20 `partial`. Model kodu dayanağı: 8 başlıkla doğrulanmış aday, 14 kaynak-yalnız, 7 yalnız rakam, 2 çöp;
hiçbiri "doğrulanmış MPN" değil. Varyant barkodları: 32 geçerli GTIN, 8 kısıtlı önek (örn. `200…`), 4 kontrol
basamağı hatalı, 17 barkodsuz. Eksik eksen: MacBook işlemci modeli (tahmin edilmedi).

## Reddedilen alternatifler
- `product.mpn/model_key` doldurmak ve `product_identity`'ye yazmak: doğrulanmamış kodu kimliğe çevirir, yanlış birleştirme.
- Yeni eşleştirme/skorlama sistemi: mevcut `resolve` altyapısı ve politikası yeterli; burada yalnız normalizasyon.
- Başlıktan model/konfigürasyon çıkarmak için model çağrısı: kapsam dışı ve doğrulanamaz.

## Güncelleme (13 Aralık 2026): GTIN çelişki kuralı ve kapsamlı üretim yazımı
- **GTIN biçim doğrulaması ≠ ürün kimliği doğrulaması.** Geçerli biçimli (kontrol basamağı, kısıtlı önek dışı) ortak GTIN yalnız
  bir kanıttır. Ortak GTIN marka, başlıkla doğrulanmış model kodu, konfigürasyon ekseni, varyant (beden etiketi/renk) ya da
  ana ürün–aksesuar kanıtıyla ÇELİŞİYORSA `compare` `conflicting_evidence` döner (`same_variant` ÜRETİLMEZ; neden listesi
  `gtin_format_valid_not_identity_proof` + çelişkiler). GTIN-14 paket göstergesi (koli) ortaksa `uncertain`.
- **Üretim yazımı genel kilit değil:** `python -m resolve.model_identity_run apply --confirm --allow-production --limit N`
  en fazla 50 kaynak ürün; yalnız `source_product_identity`ye yazar (product/offer/GTIN/MPN/marka değişmez). Kaynak teklif →
  ürün bağı (`offer(merchant, external_id)` → `product.source_offer_id`) doğrulanamayan ürün yazılmaz. Önceki kayda göre eksik
  (varyant/eksen/GTIN azalmış ya da başlıkla doğrulanmış model kodu kaybolmuş) yeni kayıt önceki kaydı EZMEZ (`--accept-shrink`
  ile insan onayı). `undo --allow-production` en fazla 50 satır siler, yalnız o kaynak ve sürüm.
