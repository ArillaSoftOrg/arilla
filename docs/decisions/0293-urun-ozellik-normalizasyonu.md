# 0293 — Ürün özellik normalizasyonu: kaynaktan bağımsız, kategori farkındalıklı ilk sürüm

**Tarih:** 13 Aralık 2026 · **Durum:** kabul edildi (kod, veri dosyaları, migration 0144). **Hiçbir üretim verisi
yazılmadı; toplu geri doldurma, model çağrısı ve yeni veri toplama yok.**
**İlişkili:** 0286 (snapshot), 0289 (kategori eşdeğerliği), CLAUDE.md kural 3 (AI çıktısı saklanır; bu sürümde AI yok), kural 5 (şemanın tek sahibi `packages/db`).

## Bağlam

Trendyol snapshot'larında (`source_product_snapshot.attributes`) 31 üründe 607 özellik satırı ve **181 farklı
özellik anahtarı** kayıtlı. Gözlem: (1) aynı anahtar kimliği kategoriye göre farklı şey taşır (Kapasite: çantada
litre, beyaz eşyada litre, bilgisayarda GB/TB); (2) farklı kimlikler aynı kavramdır (RAM: 232 ve 523; ekran
boyutu: 23 ve 670; pil: 226 ve 686); (3) değerler karışık biçimdedir (`15,6 inç`, `1 TB`, `220 - 240 V`,
`4 GB ve altı`, `12+`, `Var/Yok`); (4) birçok değer aralık kovasıdır (`2 - 4 kg`, `0 - 250 Watt`).

## Karar

1. **Üç katman, kaynak bilgisi yalnız eşleme dosyasında.** `attributes/data/attribute_vocab.tsv`: kaynaktan
   bağımsız kanonik sözlük (83 anahtar; tür number/enum/boolean/text/list, sayılar için birim ailesi).
   `attributes/data/<kaynak>_attribute_map.tsv`: kaynak anahtar kimliği → kanonik anahtar, **kategori kapsamıyla**
   (Trendyol kategori yolu öneki; en uzun eşleşen kapsam kazanır, hiçbiri eşleşmezse yazılmaz) ve durumla
   (`onayli` yazılır | `oneri` yalnız raporlanır | `inceleme` karar yok). Yeni kaynak yalnız yeni bir eşleme
   dosyası ekler; sözlük, ayrıştırıcı ve tablo değişmez.
2. **Değer normalizasyonu saf ve deterministiktir** (`values.py`, `normalize.py`; model yok). Sayı + birim
   aileye çevrilir (GB, inç, Hz, mAh, W, V, cm, kg, L, ml, ay, dk, MP, dB; **1 TB = 1000 GB**); aralık
   `value_number..value_number_max`; "ve üstü / ve altı / 12+" `bound = min|max`; Var/Yok mantıksal; enum
   ASCII slug + küçük, belgeli eş anlamlı tablosu (renk, işletim sistemi, bağlantı); liste ayrıştırılır;
   `Belirtilmemiş` değeri yazılmaz. **Birim koruması:** değer kanonik anahtarın birim ailesine uymuyorsa
   yazılmaz (`16 GB` bir litre alanına gitmez). Aynı kanonik anahtara giden iki kaynak: dosya sırası
   öncelik; çakışan aralık/değer *tutarlı*, ayrışan *çelişki* olarak raporlanır, sessiz ezme yok.
3. **Saklama (migration 0144, yalnız ekleme).** `attribute_definition` (sözlük aynası) ve `product_attribute`
   (PK `(product_id, attribute_key, source)`; normalize değer + ham anahtar/değer izi + eşleme ve normalizer
   sürümü + snapshot). Ham değer kaybolmaz; kaynak kategori ve ManiCepte kategorisi ayrı kalır.
4. **Çalıştırma küçük ve açıktır.** `python -m attributes report` YALNIZCA OKUR (snapshot'lar üzerinden kapsam,
   eşleme bekleyenler, sorunlu değerler); `apply --confirm --limit N` varsayılan 500 ürünle sınırlıdır
   (toplu geri doldurma yoktur), idempotenttir, kaynağın artık vermediği satırı siler; `undo --confirm
   --normalizer-version N` o sürümü geri alır. Yalnız `trendyol` mağazası.
5. **Kapsam dışı (ayrı karar):** istek yolunda okuma/filtre (`packages/core`), AI ile uzun kuyruk eşleme,
   kategori düğümüne göre zorunlu/önerilen özellik şeması, `category_facet_profile` besleme, toplu geri doldurma.

## İlk sürümün ölçümü (kayıtlı 31 ürün, 607 satır) — regresyon kilididir

Gelişim kümesidir (eşleme bu satırlarla yazıldı); bağımsız doğrulama değildir.
416 satır yazılabilir (%68,5), 14 tutarlı/yinelenen, 40 `inceleme`, 15 `oneri`, 118 eşlemesiz (uzun kuyruk,
**tahmin edilmez**, raporlanır), 3 belirtilmemiş, 1 çözülemeyen (`Paylaşımlı` GPU belleği). Birim uyumsuzluğu,
birimsiz değer ve çelişki: 0.

## Gerekçe

Satır içi değer ayrıştırma kategori ve kaynak bilgisi olmadan yanlış yazar (aynı kimlik farklı anlam);
sözlüğü kaynaktan ayırmak ikinci mağazayı eşleme dosyası eklemeye indirger. Önce `oneri/inceleme` ayrımı
insan onayını korur (karar 0289 ile aynı disiplin).

## Reddedilen alternatifler

- **Serbest metin `product.attributes` JSONB'sini yeniden doldurmak:** kaynak izi, birim ve sürüm yok; sıcak
  `product` tablosuna yazar (WAL, karar 0185).
- **Uzun kuyruğu modelle eşlemek:** ücretli çağrı ve doğrulanamayan çıktı; bu sürümün kapsamı dışı.
- **Kategoriye bakmadan anahtar kimliğiyle eşlemek:** Kapasite/Özellik/Tip gibi kimlikler yanlış yazardı.

## Güncelleme (13 Aralık 2026): anlam ayrımı, eşleme kararları, kısmi snapshot koruması

1. **Sayı anlamları ayrıdır** (`value_kind`, migration 0145): `exact` (15,6), `range` (2 - 4 kg, 220 - 240 V:
   değer bu aralıktadır ya da cihaz bu aralığı destekler), `alternatives` (**50 Hz / 60 Hz**: ayrı seçenekler,
   aradaki değerler geçerli DEĞİLDİR; `value_alternatives`, `value_number` boş), `min` ("12+", "20 MP ve üstü"),
   `max` ("4 GB ve altı"). `/` ayırıcı alternatif, `-` aralık; karışık ayırıcı, sınır + aralık ve 6'dan çok sayı
   yazılmaz. Sayı içermeyen metin (`Paylaşımlı`, `Dahili`, `HDD Yok`) `non_numeric` olur ve hiçbir kapasiteye
   dönüşmez. Veritabanı tutarsız şekli reddeder (CHECK).
2. **Öneri eşlemeleri gerçek anlamlarıyla değerlendirildi (31 üründeki kategori bağlamıyla):**
   - **Materyal (14):** çanta, ayakkabı, elektrikli ev aletleri ve mobilyada gövde materyalidir (Kumaş, Çelik,
     Plastik, Ahşap, Suntalam) → `onayli` (kategori kapsamlı, `material` enum). **Giyimde** "%100 Pamuk" gibi
     karışım metnidir ve Materyal Bileşeni (987) ile örtüşür → **beklemede** (`oneri`).
   - **Siluet (880):** Kalıp (179) ile aynı değerleri taşıyor ama aynı kavram olduğu kanıtlı değil → kalıpla
     birleştirilmedi; ayrı kanonik anahtar `silhouette` → `onayli`.
   - **Pişirme Kapasitesi (950):** toplam hacim/hazne/su kapasitesiyle aynı şey değil → ayrı anahtar
     `cooking_capacity_l`, yalnız Elektrikli Ev Aletleri kapsamında → `onayli`.
   - **Tasarım (259):** tek gözlem, Stil (250) ile aynı değer, anlam belirsiz → **beklemede**.
3. **Eksik/kısmi snapshot önceki geçerli özellikleri silmez ve üzerine yazmaz.** Yeni snapshot, satırları son
   yazan snapshot'ın yarısından az özellik taşıyorsa, özellik listesi boşsa ya da kategori yolu kısalmışsa
   KISMİ sayılır: ürün atlanır (`skipped_partial`), önceki satırlar aynen kalır. Gerçek bir daralma insan
   incelemesiyle `apply --accept-shrink` ile kabul edilir. Yeterince dolu snapshot'ta kaynağın artık vermediği
   özellik silinir (kontrollü bayat silme).
4. Normalizer ve eşleme sürümü 2. Kayıtlı 31 ürün: yazılabilir 416 → 427, `oneri` 15 → 4 (Giyim Materyal 3,
   Tasarım 1), `non_numeric` 1. 118 eşlemesiz satır için sözlük çalışması başlatılmadı.
