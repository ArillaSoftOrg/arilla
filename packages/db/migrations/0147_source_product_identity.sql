-- kind: schema
-- 0147 — Kaynak urun kimligi: model, konfigurasyon, varyant ve kimlik kanitlari (karar 0297)
--
-- YALNIZCA EKLEME. Yeni tablo; `product`, `offer`, `product_identity`, `canonical_variant` ve
-- `source_product_snapshot` degismez. Paralel eslestirme sistemi DEGILDIR: hicbir urunu birlestirmez,
-- `product_identity`ye yazmaz. Bir kaynak urunun kimlik KATMANLARINI ayri ve kanitlariyla saklar:
-- aile ipucu (productGroupId esitlik kaniti degildir), model kodu (productCode MPN sayilmaz; dayanak
-- title_confirmed | source_only | junk | title_only), model surumu, kategoriye gore kimlik belirleyen
-- konfigurasyon, varyant eksenleri ve varyantlarin ham barkodu/dogrulanmis GTIN'i, uyumluluk hedefleri,
-- belirsizlik listesi ve cozumleyici surumu. PK (source, external_id): her kosu ayni satiri gunceller;
-- geri alma `resolver_version` ile. Tablo bos baslar; ilk surumde uretime yazim yoktur.
-- Geri alma: once kod; tablo zararsiz kalir.

CREATE TABLE IF NOT EXISTS source_product_identity (
    source            TEXT        NOT NULL CHECK (source ~ '^[a-z][a-z0-9_]{1,39}$'),
    external_id       TEXT        NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 100),
    snapshot_id       BIGINT      CHECK (snapshot_id IS NULL OR snapshot_id > 0),
    status            TEXT        NOT NULL CHECK (status IN ('resolved', 'partial', 'ambiguous')),
    identity_key      TEXT        CHECK (identity_key IS NULL OR char_length(identity_key) <= 300),
    model_code        TEXT        CHECK (model_code IS NULL OR char_length(model_code) <= 100),
    model_code_basis  TEXT        CHECK (model_code_basis IS NULL OR model_code_basis IN
                                     ('candidate_title_confirmed', 'source_only', 'junk', 'title_only', 'numeric_only')),
    model_version     TEXT        CHECK (model_version IS NULL OR char_length(model_version) <= 60),
    family            JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(family) = 'object'),
    configuration     JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(configuration) = 'object'),
    variant_axes      JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(variant_axes) = 'object'),
    variants          JSONB       NOT NULL DEFAULT '[]'::jsonb
                                  CHECK (jsonb_typeof(variants) = 'array' AND jsonb_array_length(variants) <= 60),
    source_codes      JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(source_codes) = 'object'),
    gtins             TEXT[]      NOT NULL DEFAULT '{}' CHECK (cardinality(gtins) <= 60),
    compatibility     JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(compatibility) = 'object'),
    uncertainties     TEXT[]      NOT NULL DEFAULT '{}' CHECK (cardinality(uncertainties) <= 40),
    evidence          JSONB       NOT NULL DEFAULT '{}'::jsonb
                                  CHECK (jsonb_typeof(evidence) = 'object' AND pg_column_size(evidence) <= 8192),
    resolver_version  SMALLINT    NOT NULL CHECK (resolver_version >= 1),
    observed_at       TIMESTAMPTZ NOT NULL,
    written_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (source, external_id),
    CONSTRAINT source_product_identity_gtins_valid CHECK (
        array_to_string(gtins, ',') ~ '^([0-9]{14}(,[0-9]{14})*)?$'
    )
);
CREATE INDEX IF NOT EXISTS source_product_identity_model_idx
    ON source_product_identity (model_code) WHERE model_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS source_product_identity_gtins_idx
    ON source_product_identity USING gin (gtins);
CREATE INDEX IF NOT EXISTS source_product_identity_version_idx
    ON source_product_identity (source, resolver_version);
