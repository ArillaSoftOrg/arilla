# 0370 — Ortak ürün uygunluk doğrulayıcısı

## Karar

Bütün arama yüzeyleri, ürün gösterilmeden önce aynı modelsiz kurallardan geçer
(`packages/core/src/search/relevance/`). Bayrak `SEARCH_RELEVANCE=off|shadow|on`, varsayılan `off`.

1. **Yanlış ürün hiçbir koşulda gösterilmez.** Sonuç az ya da sıfır olsa da doldurma ve gevşetme yoktur.
2. **Zorunlu kriterle çelişen ürün elenir** (geriye itilmez): tür, renk, bütçe, dışlama.
3. **Çelişki bilinmezlik değildir.** Kanıtı olmayan ürün (rengi yazmayan kazak) elenmez, arkaya konur.
   Sohbetteki daha katı 0346 kuralı aynen kalır.
4. Elenenin yerine aynı sıradaki sonraki adaylar gelir. İstek başına pencere bütçesi vardır; kalıcı
   aday sınırı yoktur, "sonraki" bağlantısı ham aday konumunu (`imlec`) taşır.
5. `shadow` sonucu değiştirmez; yalnız sayı ve neden kodu loglar.

Bayrak açıkken 0351 madde 3 ("tek olumsuz işaret geriye iner") ve 0066/0214 gevşetmeleri gösterim
için geçerli değildir: gevşetme aday üretir, son sözü doğrulayıcı söyler.

## Kurallar

- Baş isim: başlık, aranan türün hemen ardından başka bir ürünün adıyla bitiyorsa ("Kazak Elbise",
  "Kulaklık Standı"). Kategori aranan türü doğruluyorsa uygulanmaz.
- Kategori: başka ailede ve başlık türü desteklemiyor. Başlık türü adlandırıyorsa (hedef ya da yan parça
  olarak değil) kategori tek başına elemez: ağaçta aynı tür birden çok ailede durabiliyor.
- Renk: başlık yalnız başka renk söylüyor. Marka adındaki renk ve "gold/rose/violet/orange" hüküm vermez;
  dışlanan rengin kendi sözü ise ("altın olmayan" için "gold") kanıttır. Dışlama işaretleri: olmasın,
  olmayan, olmadan, hariç, dışında, değil.
- Bütçe ve dışlanan marka: gösterilen değer aralık dışında.
- Katalog dışı canlı ve ikinci el ilanlarda yalnız renk çelişkisi (sonuç saklanmaz, 0323).
  Google grounding sonuçlarına dokunulmaz (0102).

## Bilinen sınırlar

- Renk verisi (`product.color`) boştur; renk kanıtı yalnız başlıktan gelir.
- Kategorisiz ve anahtar kelime yığını başlıklarda baş isim kuralı yanılabilir.
- Fotoğraftan çıkan renk de zorunlu sayılır: tanınan modelin başka rengi gösterilmez.
- Bayrak açıkken toplam "N+" (alt sınır) olabilir.

## Model doğrulaması (uygulanmadı)

Gerekirse model sorgu hükmü değil ürün gerçeği (tür, rol, renk) üretir; `product_id`, başlık özeti ve
model sürümüyle bir kez yazılır, her sorguda yeniden kullanılır. CLAUDE.md kural 1 istisnası,
migration ve `api_usage` gerektirir; ölçüme göre ayrıca karar verilir.

## Reddedilen alternatifler

- Yanlış ürünü geriye itmek: az sonuçlu aramada yine görünür.
- Sorguya ya da kategoriye özel yasak listesi: her yeni ürün yeni istisna ister.
- İstek yolunda modelle doğrulama: gecikme ve maliyet; önce modelsiz kuralların açığı ölçülür.
- Sayfadan sonra süzmek: sayfa kısalır ve sayfalama kayar.
