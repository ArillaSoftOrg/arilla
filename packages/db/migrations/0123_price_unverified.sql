-- kind: schema
-- 0123 — dogrulanamayan fiyatin gece on hesaplamasi (docs/decisions/0227)
--
-- Karar 0156'nin tazelik kurali (feed_source.config.freshness) okuma aninda hesaplaniyordu; uretimde
-- aramayi ~2,7 kat yavaslatti. Python gece isi (`feeds unverified-refresh`) karari bir kez verir ve
-- bu iki dar tabloya ARTIMLI yazar; istek yolu yalniz birincil anahtarla okur.
--
-- offer_price_unverified: politikali beslemelerde fiyati dogrulanamayan teklif (yokluk = dogrulanmis).
-- product_price_unverified: aktif teklifi olan ve aktif tekliflerinin HICBIRI dogrulanmamis urun.
--
-- offer/product satirlarina yazilmaz (genis satir, WAL; karar 0185). price_point degismez.
-- Yalnizca ekleme; tablolar bosken okuma yolu hicbir urunu gizlemez. Geri alma: politikayi kaldirmak
-- (okuma aninda durur); tablolar zararsiz kalabilir.

CREATE TABLE IF NOT EXISTS offer_price_unverified (
    offer_id    BIGINT      PRIMARY KEY REFERENCES offer(id) ON DELETE CASCADE,
    -- offer.product_id kopyasi (urun tablosunu hesaplamak icin); bagsiz teklifte NULL.
    product_id  BIGINT,
    reason      TEXT        NOT NULL CHECK (reason IN ('offer_missing', 'source_stale', 'feed_closed')),
    since       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS offer_price_unverified_product_idx
    ON offer_price_unverified (product_id) WHERE product_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS product_price_unverified (
    product_id  BIGINT      PRIMARY KEY REFERENCES product(id) ON DELETE CASCADE,
    since       TIMESTAMPTZ NOT NULL DEFAULT now()
);
