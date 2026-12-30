-- kind: schema
-- 0166: precomputed observed price drops (docs/decisions/0379).
--
-- A batch job (`python -m deals`) derives these rows from verified price observations; the request
-- path only reads them. Derived data: safe to empty and rebuild. No personal data. Additive only.

CREATE TABLE IF NOT EXISTS price_drop (
    offer_id        BIGINT      PRIMARY KEY REFERENCES offer(id) ON DELETE CASCADE,
    product_id      BIGINT      NOT NULL REFERENCES product(id) ON DELETE CASCADE,
    merchant_id     BIGINT      NOT NULL REFERENCES merchant(id) ON DELETE CASCADE,
    brand_id        BIGINT      REFERENCES brand(id) ON DELETE SET NULL,
    category_key    TEXT        NOT NULL,
    currency        CHAR(3)     NOT NULL,
    -- Minor units of `currency`; never compared across currencies.
    current_price   BIGINT      NOT NULL,
    reference_price BIGINT      NOT NULL,
    savings         BIGINT      NOT NULL,
    drop_bp         INTEGER     NOT NULL,
    -- 'previous': the last verified day before the drop; 'median': median of at least 7 verified
    -- days in the 30 days before the drop started.
    method          TEXT        NOT NULL,
    dropped_at      TIMESTAMPTZ NOT NULL,
    -- Latest verified observation of the current price.
    verified_at     TIMESTAMPTZ NOT NULL,
    -- [["YYYY-MM-DD", price], ...] verified days only, oldest first.
    spark           JSONB       NOT NULL,
    computed_at     TIMESTAMPTZ NOT NULL,
    CONSTRAINT price_drop_price_check CHECK (current_price > 0 AND current_price < reference_price),
    CONSTRAINT price_drop_savings_check CHECK (savings = reference_price - current_price),
    CONSTRAINT price_drop_bp_check CHECK (drop_bp BETWEEN 1500 AND 8500),
    CONSTRAINT price_drop_method_check CHECK (method IN ('previous', 'median')),
    CONSTRAINT price_drop_spark_check CHECK (jsonb_typeof(spark) = 'array')
);
CREATE INDEX IF NOT EXISTS price_drop_category_idx
    ON price_drop (currency, category_key, drop_bp DESC, offer_id);
CREATE INDEX IF NOT EXISTS price_drop_currency_idx
    ON price_drop (currency, drop_bp DESC, offer_id);
-- One card per product and currency.
CREATE UNIQUE INDEX IF NOT EXISTS price_drop_product_idx ON price_drop (product_id, currency);
