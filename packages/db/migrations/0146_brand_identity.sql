-- kind: schema
-- 0146 — Marka kimligi: kaynak markasi ile kanonik marka ayrimi (karar 0296)
--
-- YALNIZCA EKLEME. `brand` (kanonik marka), `offer.brand_raw`, `product.brand_id` ve
-- `product_classification` AYNEN kalir; paralel marka sistemi YOKTUR. Iki yeni tablo:
--   `source_brand`: bir magazanin marka KIMLIGI (Trendyol `brand.id`/`webBrand.id`) -> kanonik `brand`;
--     durum (linked | unlinked | ambiguous | junk | seller | conflict), dayanak, kanit ve cozumleyici
--     surumu. Belirsiz/celiskili/eslesmeyen marka birlestirilmez (`brand_id` NULL).
--   `brand_alias`: insan onayli takma ad ("L'Oreal Paris" -> "loreal"); magazaya ozel ya da genel.
-- Tablolar bos baslar; ilk surumde uretime YAZIM YOKTUR (yalniz yerel/olcum). Geri alma:
-- `python -m classify brand-identity undo --resolver-version N`; tablolar zararsiz kalir.

CREATE TABLE IF NOT EXISTS brand_alias (
    id             BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    brand_id       BIGINT      NOT NULL REFERENCES brand(id) ON DELETE CASCADE,
    alias_key      TEXT        NOT NULL CHECK (alias_key ~ '^[a-z0-9]{2,60}$'),
    alias_raw      TEXT        NOT NULL CHECK (char_length(alias_raw) BETWEEN 1 AND 80),
    kind           TEXT        NOT NULL CHECK (kind IN ('spelling', 'abbreviation', 'former_name', 'transliteration')),
    source         TEXT        CHECK (source IS NULL OR source ~ '^[a-z][a-z0-9_]{1,39}$'),
    status         TEXT        NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved')),
    note           TEXT        CHECK (note IS NULL OR char_length(note) <= 200),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS brand_alias_key_scope_uniq
    ON brand_alias (alias_key, COALESCE(source, ''));
CREATE INDEX IF NOT EXISTS brand_alias_brand_idx ON brand_alias (brand_id);

CREATE TABLE IF NOT EXISTS source_brand (
    source            TEXT        NOT NULL CHECK (source ~ '^[a-z][a-z0-9_]{1,39}$'),
    source_brand_id   BIGINT      NOT NULL CHECK (source_brand_id >= 0),
    web_brand_id      BIGINT      CHECK (web_brand_id IS NULL OR web_brand_id >= 0),
    name_raw          TEXT        NOT NULL CHECK (char_length(name_raw) <= 120),
    name_key          TEXT        NOT NULL CHECK (char_length(name_key) <= 120),
    brand_id          BIGINT      REFERENCES brand(id) ON DELETE SET NULL,
    status            TEXT        NOT NULL CHECK (status IN ('linked', 'unlinked', 'ambiguous', 'junk', 'seller', 'conflict')),
    basis             TEXT        NOT NULL CHECK (basis IN ('name_key', 'alias', 'manual', 'none')),
    evidence          JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(evidence) = 'object' AND pg_column_size(evidence) <= 4096),
    resolver_version  SMALLINT    NOT NULL CHECK (resolver_version >= 1),
    observed_at       TIMESTAMPTZ NOT NULL,
    written_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (source, source_brand_id),
    CONSTRAINT source_brand_linked_has_brand CHECK ((status = 'linked') = (brand_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS source_brand_brand_idx ON source_brand (brand_id) WHERE brand_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS source_brand_version_idx ON source_brand (source, resolver_version);
