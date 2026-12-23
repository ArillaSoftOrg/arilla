-- kind: schema
-- 0129 — kategori facet profili (sohbet asistani plani F2; netlestirme sondasi)
--
-- Gece toplu isi (`python -m facet_profile`) yayindaki urunlerden kategori basina ozet uretir:
-- urun sayisi, fiyat yuzdelikleri (kurus), en sik markalar, oznitelik doluluk oranlari ve en sik
-- degerler. Istek yolu yalniz OKUR (kural 2: hesap sorgu aninda yapilmaz). Netlestirme politikasi
-- "aramadan once soru gerekli mi" kararini bu profilden verir; pahali arama kosmaz.
--
-- Kisisel veri yok; yalniz katalog ozeti. Yalnizca ekleme. Geri alma: kod geri alinir, tablo
-- zararsiz kalir (bos ya da eski profil kullanilmaz).

CREATE TABLE IF NOT EXISTS category_facet_profile (
    category_id      BIGINT      PRIMARY KEY REFERENCES category(id) ON DELETE CASCADE,
    profile_version  SMALLINT    NOT NULL,
    product_count    INTEGER     NOT NULL,
    sample_size      INTEGER     NOT NULL,
    priced_share     REAL        NOT NULL,
    -- Kurus; fiyatli urun yoksa NULL. p10 <= p25 <= p50 <= p75 <= p90.
    price_p10        BIGINT,
    price_p25        BIGINT,
    price_p50        BIGINT,
    price_p75        BIGINT,
    price_p90        BIGINT,
    -- [{"brand": "...", "share": 0.12}] en fazla 10.
    top_brands       JSONB       NOT NULL DEFAULT '[]'::jsonb,
    brand_fill       REAL        NOT NULL DEFAULT 0,
    color_fill       REAL        NOT NULL DEFAULT 0,
    -- {"ram": {"fill": 0.42, "values": [{"value": "16 gb", "share": 0.3}]}} en fazla 12 anahtar.
    attributes       JSONB       NOT NULL DEFAULT '{}'::jsonb,
    computed_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT category_facet_profile_counts_check CHECK (
        product_count >= 0 AND sample_size >= 0 AND sample_size <= product_count
        AND priced_share BETWEEN 0 AND 1 AND brand_fill BETWEEN 0 AND 1
        AND color_fill BETWEEN 0 AND 1 AND profile_version >= 1
    ),
    CONSTRAINT category_facet_profile_price_order CHECK (
        price_p10 IS NULL OR (
            price_p10 >= 0 AND price_p10 <= price_p25 AND price_p25 <= price_p50
            AND price_p50 <= price_p75 AND price_p75 <= price_p90
        )
    ),
    CONSTRAINT category_facet_profile_brands_check CHECK (
        jsonb_typeof(top_brands) = 'array' AND jsonb_array_length(top_brands) <= 10
    ),
    CONSTRAINT category_facet_profile_attributes_check CHECK (
        jsonb_typeof(attributes) = 'object' AND pg_column_size(attributes) <= 16384
    )
);

CREATE INDEX IF NOT EXISTS category_facet_profile_computed_idx
    ON category_facet_profile (computed_at);
