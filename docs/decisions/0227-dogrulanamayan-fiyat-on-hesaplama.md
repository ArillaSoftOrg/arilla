# 0227 — Doğrulanamayan fiyatın gece ön hesaplaması

**Tarih:** 29 Kasım 2026
**Durum:** Kabul edildi (29 Kasım 2026, kullanıcı onayı). Kod bu kararla üç PR'da gelir: şema → gece işi → okuma yolu.
**İlişkili:** 0156 (teklif tazeliği), 0145 (günlük besleme), 0226 (arama zaman sınırı), 0185 (WAL azaltma).
**Kural:** CLAUDE.md "Benzerlik sorgu anında hesaplanmaz" ile aynı ilke: pahalı karar toplu işte verilir, istek yolu okur.

## Bağlam

Karar 0156'nın tazelik kuralı (`feed_source.config.freshness`) bugün **okuma anında** hesaplanıyor
(`packages/core/src/offers/freshness.ts`): her aday ürün için teklif → üyelik → besleme → sürüm sayımı.
29 Kasım ölçümü (üretim, 7 ve 14 numaralı beslemelerde `unverified_after_days: 10`):

- Geri alınan işlemde örnek: ürünlerin ~%54'ü, aktif tekliflerin ~%55'i doğrulanamaz.
- Canlı kısa deneme (8 sorgu, hemen geri alındı): `/sohbet?q=` toplamı 4,4 sn → 12,2 sn (~2,7 kat).
  15 sn sınırla (0226) bile yaygın sorgular zaman aşımına, yani **boş sonuca** düşer.
- Üyelik: 15,4 M; 10 günden eski 8,55 M. Her gün 0,4–1,3 M üyelik eşiği geçer; 590 bin teklifin
  birden fazla üyeliği var.

Politika açılmadığı için kullanıcı bugün kaynakta artık bulunmayan tekliflerin **eski fiyatını**
görüyor. Hedef doğru sonuç: eski fiyat gösterilmesin, ama arama boş da dönmesin.

## Karar

### Şema (migration 0123, yalnız ekleme)

```sql
CREATE TABLE offer_price_unverified (
  offer_id    bigint PRIMARY KEY REFERENCES offer(id) ON DELETE CASCADE,
  product_id  bigint,                       -- offer.product_id kopyası (ürün tablosu için)
  reason      text NOT NULL CHECK (reason IN ('offer_missing', 'source_stale', 'feed_closed')),
  since       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX offer_price_unverified_product_idx ON offer_price_unverified (product_id);

CREATE TABLE product_price_unverified (
  product_id  bigint PRIMARY KEY REFERENCES product(id) ON DELETE CASCADE,
  since       timestamptz NOT NULL DEFAULT now()
);
```

Dar tablolar (tahmini 8,5 M + 7,8 M satır, toplam ~1,2 GB indeksle). `offer` ve `product`
satırlarına dokunulmaz: geniş satırların gecelik güncellenmesi WAL'i şişirirdi (0185).
`price_point` değişmez (kural 4).

### Gece işi (`python -m feeds unverified-refresh`, `services/ingest`)

- `feeds daily` akşam koşusunun **son adımı** olarak, politikalı en az bir besleme varsa çalışır;
  elle de çağrılabilir. `job_run.job = 'price_unverified'` (0174 sonuç sözleşmesi).
- Kural 0156 ile **birebir aynı**: yaş (`unverified_after_days`) **ve** son görülmeden sonra en az
  `min_absent_days` farklı UTC gününde başarılı sürüm; ya da `source_stale_after_days` aşımı; ya da
  besleme `disabled`/`gone`. Birden çok politikalı üyelikte biri tazeyse teklif doğrulanmıştır.
- Sürüm sayımı `(feed_source_id, last_snapshot_id)` grubu başına bir kez yapılır (birkaç yüz grup),
  satır başına değil.
- **Artımlı yazım:** hedef küme geçici tabloda hesaplanır; yalnız fark yazılır (çıkanlar silinir,
  girenler eklenir). Ürün tablosu: aktif teklifi olan ve aktif tekliflerinin **hiçbiri** doğrulanmış
  olmayan ürün. Partiler halinde, mevcut WAL geri basınç denetimiyle (0134/0185).
- Politikası kaldırılan beslemenin satırları bir sonraki koşuda temizlenir.
- İdempotent: aynı durumda ikinci koşu hiçbir satır yazmaz (kural 7).

### Okuma yolu (`packages/core/src/offers/freshness.ts`)

Dört fonksiyonun imzası değişmez; bütün çağıranlar (arama, ürün sayfası, ana sayfa, link araması,
kayıtlı fiyat değişimi, alternatifler) kendiliğinden yeni yolu kullanır:

- `offerVerifiedSql(o)` → `NOT politika_var OR NOT EXISTS (offer_price_unverified u WHERE u.offer_id = o.id)`
- `productHasVerifiableOfferSql(p)` → `NOT politika_var OR NOT EXISTS (product_price_unverified WHERE product_id = p.id)`
  (aday başına tek birincil anahtar okuması)
- `politika_var` bugünkü gibi tek seferlik (InitPlan) kontrol olarak kalır: politika kaldırılınca
  süzme **anında** durur, gece işini beklemez (geri alma = tek UPDATE).

### Hata davranışı

- Tablolar boş ya da iş hiç koşmamışsa süzme yapılmaz (bugünkü davranış): yanlışlıkla ürün gizlenmez.
- Gece işi 48 saattir başarılı değilse yönetim panelinde uyarı; okuma son hesaplanan kümeyle sürer
  (kural zaten 10 günlük, bir gecelik gecikme sonucu değiştirmez).

### Etkinleştirme sırası (onaylı üretim adımı)

1. Üç PR dağıtılır (politika kapalıyken davranış değişmez).
2. Politika 7 ve 14'e yazılır (`ops.md` "freshness"), hemen ardından `feeds unverified-refresh` elle çalıştırılır.
3. `search-probe` ile önce/sonra: boş sonuç ve süre karşılaştırılır.

## Reddedilen alternatifler

- **Okuma anında hesaplamayı korumak:** ölçüldü, ~2,7 kat yavaş; zaman aşımı boş sonuç demek.
- **`offer`/`product` üzerinde bayrak kolonu:** geniş satırların milyonlarca gecelik güncellemesi
  (27 GB + 22 GB tablolar) WAL ve yedek boyutunu büyütür.
- **Bayat teklifleri pasifleştirmek (`is_active=false`):** 0156'nın "silme yok, geçmiş korunur" ilkesi
  ve `no_deactivate` beslemeleri; geri dönen teklif için ayrı yeniden etkinleştirme gerekir.
- **Materialized view:** tam yenileme her gece milyonlarca satır yazar; artımlı yenilemesi yok.
