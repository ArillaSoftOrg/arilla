-- kind: schema
-- 0148 — Kaynak urun aciklamasi: normalize gorunum (karar 0300)
--
-- YALNIZCA EKLEME. Yeni tablo; `source_product_snapshot` (ham `description_text`/`description_hash`,
-- yalnizca-ekleme, UPDATE/DELETE yetkisi yok), `product` ve `offer` degismez. HAM ACIKLAMA BURADA
-- KOPYALANMAZ: ham metin snapshot'ta kalir; bu satir ondan TUREYEN, kaynaktan bagimsiz, deterministik
-- normalize gorunumu (HTML/gorunmez karakter temizligi, blok yapisi, tekrar ve magaza reklami ayiklama)
-- ile olgu kumelerini (sayi+birim, olumsuzluk/kisit, uyumluluk, paket icerigi, malzeme), kayip olgulari,
-- olcumleri, kapsam bayraklarini ve baslik/ozelliklerle tutarlilik sonucunu saklar. Aciklama hicbir
-- zaman dogrulanmis urun bilgisi degildir (`verification` yalniz 'unverified'). Model/ceviri yok.
-- PK (source, external_id); geri alma `normalizer_version` ile. Tablo bos baslar; uretime yazim yok.
-- Geri alma: once kod; tablo zararsiz kalir.

CREATE TABLE IF NOT EXISTS source_product_description (
    source              TEXT        NOT NULL CHECK (source ~ '^[a-z][a-z0-9_]{1,39}$'),
    external_id         TEXT        NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 100),
    snapshot_id         BIGINT      CHECK (snapshot_id IS NULL OR snapshot_id > 0),
    status              TEXT        NOT NULL CHECK (status IN ('normalized', 'empty')),
    raw_hash            CHAR(64)    CHECK (raw_hash IS NULL OR raw_hash ~ '^[0-9a-f]{64}$'),
    raw_chars           INTEGER     NOT NULL CHECK (raw_chars >= 0),
    language            TEXT        NOT NULL CHECK (language IN ('tr', 'en', 'mixed', 'unknown')),
    normalized_text     TEXT        NOT NULL CHECK (char_length(normalized_text) <= 16000),
    blocks              JSONB       NOT NULL DEFAULT '[]'::jsonb
                                    CHECK (jsonb_typeof(blocks) = 'array' AND jsonb_array_length(blocks) <= 600),
    removed             JSONB       NOT NULL DEFAULT '[]'::jsonb
                                    CHECK (jsonb_typeof(removed) = 'array' AND jsonb_array_length(removed) <= 600),
    facts               JSONB       NOT NULL DEFAULT '{}'::jsonb
                                    CHECK (jsonb_typeof(facts) = 'object' AND pg_column_size(facts) <= 65536),
    metrics             JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metrics) = 'object'),
    coverage            JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(coverage) = 'object'),
    flags               TEXT[]      NOT NULL DEFAULT '{}' CHECK (cardinality(flags) <= 20),
    consistency         JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(consistency) = 'object'),
    verification        TEXT        NOT NULL DEFAULT 'unverified' CHECK (verification = 'unverified'),
    normalizer_version  SMALLINT    NOT NULL CHECK (normalizer_version >= 1),
    observed_at         TIMESTAMPTZ NOT NULL,
    written_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (source, external_id),
    CONSTRAINT source_product_description_empty_shape CHECK (
        (status = 'empty') = (raw_hash IS NULL AND raw_chars = 0 AND normalized_text = '')
    )
);
CREATE INDEX IF NOT EXISTS source_product_description_version_idx
    ON source_product_description (source, normalizer_version);
