-- kind: schema
-- 0144 — Kaynaktan bagimsiz, kategori farkindaligi olan urun ozelligi: `attribute_definition` +
-- `product_attribute` (karar 0293)
--
-- YALNIZCA EKLEME. Iki yeni tablo; `product` ve `source_product_snapshot` degismez.
-- `attribute_definition` kanonik sozlugun aynasidir (kaynak: services/ingest/attributes/data/
-- attribute_vocab.tsv; `python -m attributes apply` esitler). `product_attribute` urun basina
-- (kanonik anahtar, kaynak) icin TEK satirdir: normalize deger + kaynaga yakin iz (ham anahtar/deger,
-- esleme ve normalizer surumu, snapshot). Model cagrisi YOK; istek yolu yalniz okur.
--
-- Sayi degerleri aile birimine cevrilir (GB, inc, Hz, mAh, W, V, cm, kg, L, ml, ay, dk ...);
-- aralik kovasi `value_number`..`value_number_max`, "ve ustu"/"ve alti" `bound` = min|max.
-- Toplu geri doldurma bu migration'in parcasi DEGILDIR (tablolar bos baslar).
--
-- GERIYE UYUMLU: yalniz yeni tablolar. Geri alma: once kod; tablolar zararsiz kalir.

CREATE TABLE IF NOT EXISTS attribute_definition (
    key        TEXT        PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,59}$'),
    label_tr   TEXT        NOT NULL CHECK (char_length(label_tr) BETWEEN 1 AND 120),
    value_type TEXT        NOT NULL CHECK (value_type IN ('number', 'enum', 'boolean', 'text', 'list')),
    unit       TEXT        CHECK (unit IS NULL OR char_length(unit) <= 20),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT attribute_definition_number_unit_check CHECK ((value_type = 'number') = (unit IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS product_attribute (
    product_id         BIGINT      NOT NULL REFERENCES product(id) ON DELETE CASCADE,
    attribute_key      TEXT        NOT NULL REFERENCES attribute_definition(key),
    source             TEXT        NOT NULL CHECK (source ~ '^[a-z][a-z0-9_]{1,39}$'),
    source_key_id      BIGINT      NOT NULL CHECK (source_key_id >= 0),
    source_key_name    TEXT        NOT NULL CHECK (char_length(source_key_name) <= 80),
    source_value       TEXT        NOT NULL CHECK (char_length(source_value) <= 200),
    value_text         TEXT        CHECK (value_text IS NULL OR char_length(value_text) <= 200),
    value_number       NUMERIC(18, 6),
    value_number_max   NUMERIC(18, 6),
    bound              TEXT        CHECK (bound IS NULL OR bound IN ('min', 'max')),
    unit               TEXT        CHECK (unit IS NULL OR char_length(unit) <= 20),
    value_bool         BOOLEAN,
    value_tokens       TEXT[]      CHECK (value_tokens IS NULL OR cardinality(value_tokens) BETWEEN 1 AND 20),
    map_version        SMALLINT    NOT NULL CHECK (map_version >= 1),
    normalizer_version SMALLINT    NOT NULL CHECK (normalizer_version >= 1),
    snapshot_id        BIGINT      CHECK (snapshot_id IS NULL OR snapshot_id > 0),
    observed_at        TIMESTAMPTZ NOT NULL,
    written_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (product_id, attribute_key, source),
    CONSTRAINT product_attribute_one_value_check CHECK (
        (value_text IS NOT NULL)::int + (value_number IS NOT NULL)::int
        + (value_bool IS NOT NULL)::int + (value_tokens IS NOT NULL)::int = 1
    ),
    CONSTRAINT product_attribute_range_check CHECK (
        value_number_max IS NULL OR (value_number IS NOT NULL AND value_number_max > value_number)
    ),
    CONSTRAINT product_attribute_bound_value_check CHECK (bound IS NULL OR value_number IS NOT NULL)
);

-- "Su anahtar/deger iceren urunler" (filtre) ve "bu surumle yazilanlar" (geri alma) taramalari.
CREATE INDEX IF NOT EXISTS product_attribute_key_text_idx
    ON product_attribute (attribute_key, value_text) WHERE value_text IS NOT NULL;
CREATE INDEX IF NOT EXISTS product_attribute_key_number_idx
    ON product_attribute (attribute_key, value_number) WHERE value_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS product_attribute_version_idx
    ON product_attribute (source, normalizer_version, map_version);
