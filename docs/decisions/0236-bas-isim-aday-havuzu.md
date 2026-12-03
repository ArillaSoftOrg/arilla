# 0236 — Baş isim aday havuzu

**Tarih:** 3 Aralık 2026
**Durum:** Kabul edildi (kullanıcı onayı, 0235 seçenek 1). Bayrak `SEARCH_HEAD_POOL` varsayılan kapalı;
açma, prod ölçümünden sonra ayrı adım.
**İlişkili:** 0235 (aday toplama ölçümü), 0129 (aday sınırı), 0208 (en ucuz garantisi), 0197/0225 (aksesuar
kademesi), kural 2.

## Bağlam

0235: prod'da metin aramasının %87'si aday toplamada. Yaygın baş isimde trigram GIN bitmap'i bütün
eşleşmelerle kuruluyor; tarama başına ~65 bin indeks girdisi okunuyor. Aday dalı sırasız `LIMIT 1000`.

## Karar

- **Havuz:** sık baş isimler için bölüm başına (TRY / yurt dışı) en fazla 2.000 ürün kimliği, kalite
  sıralı (stokta mağaza, teklif sayısı, yeni ürün). Tablolar `search_head_pool_key` /
  `search_head_pool` (migration 0130).
- **Anahtar:** istek yolundaki slot koşulunun (`retrievalArms` + marka/kategori eşleşmeleri) kararlı
  özeti. Kurucu her terim için GERÇEK arama yolunu ölçüm izinde koşar ve kullanılan koşulu kaydeder;
  anahtar taklit edilmez. Koşul değişirse anahtar değişir, eski havuz okunmaz.
- **İstek yolu (`SEARCH_HEAD_POOL=on`):** yalnızca SAF baş isim sorgusunda kullanılır: tek slot, bulanık
  değil, kategori/renk/marka filtresi ve zorunlu/dışlanan başlık koşulu yok.
  - Taze havuz varsa (≤ 72 saat) dal havuzdan okur ve sorgunun koşulları havuz satırlarına yine
    uygulanır.
  - Taze havuz yoksa trigram dalı aynen çalışır. Seçim SQL içinde tek seferlik koşuldur; ek
    gidiş-dönüş yok.
- **Kurucu:** gece aracı (`/app/tools/head-pool.mjs`). Terimler: son 30 günün tek kelimelik sık sorguları
  ve sözlüğün tek kelimelik kategori yüzeyleri. Model ve ücretli çağrı yok.

## Ölçüm (yerel, 1 milyon sentetik ürün; prod kanıtı değil)

| | Kapalı | Açık |
|---|---|---|
| P@5 | 0,680 | 0,694 |
| nDCG@10 | 0,757 | 0,765 |
| Ürün türü doğruluğu | 0,876 | 0,888 |
| Sızıntı | 0,054 | 0,042 |
| R@50 | 0,925 | 0,918 (tolerans içinde) |
| Toplam süre | 58,1 sn | 57,8 sn |

- Gecikme yerelde nötr; yerel trigram zaten hızlı.
- İlk sürüm aksesuar ve `head_only` adımlarını yavaşlattı (havuzun çoğu ek koşullarla eleniyordu). Bu
  yüzden kapsam saf baş isimle sınırlandı.

**Prod kabulü:** salt okunur benchmark, yalnız benchmark sürecinde `SEARCH_HEAD_POOL=on`.
- Kısa sorgularda p95 en az %40 düşmeli.
- Kalite metriklerinde gerileme olmamalı (tolerans ±1 puan).

## Sınırlar

- Tazelik gece işine bağlıdır. Yeni yayımlanan ürün bir sonraki koşuya kadar havuzda yoktur; havuzu
  olmayan terim etkilenmez.
- Havuz kalite sıralıdır, fiziksel sıra değil. "En ucuz" garantisi için havuz ayrıca fiyatla da
  sıralanabilir (0208); bu sürümde yok.
- Çok slotlu sorgular ("wireless earbuds") kapsam dışıdır; ayrı ölçüm ister.
