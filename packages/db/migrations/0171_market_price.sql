-- kind: schema
-- 0171: market data collected from an authorised comparison source (docs/decisions/0385).
--
-- `market_price_day` is the lowest price ACROSS stores for a product on a day, as the source
-- reports it. It is not any store's history and never goes into `price_point`. No personal data.

CREATE TABLE IF NOT EXISTS market_product (
    id           BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source       TEXT        NOT NULL CHECK (source IN ('cimri')),
    external_id  TEXT        NOT NULL,
    url          TEXT        NOT NULL,
    name         TEXT        NOT NULL,
    brand        TEXT,
    category     TEXT,
    gtin         TEXT,
    image_urls   JSONB       NOT NULL DEFAULT '[]',
    attributes   JSONB       NOT NULL DEFAULT '[]',
    -- Filled only by a later matching step; never guessed at import.
    product_id   BIGINT      REFERENCES product(id) ON DELETE SET NULL,
    observed_at  TIMESTAMPTZ NOT NULL,
    imported_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (source, external_id)
);

-- Store offers as listed by the source at `observed_at`.
CREATE TABLE IF NOT EXISTS market_offer (
    market_product_id BIGINT      NOT NULL REFERENCES market_product(id) ON DELETE CASCADE,
    url               TEXT        NOT NULL,
    merchant_name     TEXT        NOT NULL,
    seller_name       TEXT,
    price             BIGINT      NOT NULL CHECK (price > 0),
    in_stock          BOOLEAN,
    item_condition    TEXT,
    observed_at       TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (market_product_id, url, observed_at)
);

-- `day` is when the source observed the price; `imported_at` is when we stored it.
-- First write wins: a later import never overwrites a stored day.
CREATE TABLE IF NOT EXISTS market_price_day (
    market_product_id BIGINT      NOT NULL REFERENCES market_product(id) ON DELETE CASCADE,
    day               DATE        NOT NULL,
    price             BIGINT      NOT NULL CHECK (price > 0),
    imported_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (market_product_id, day)
);
