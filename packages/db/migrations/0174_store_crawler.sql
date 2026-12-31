-- kind: schema
-- 0174: server-side store crawler (docs/decisions/0389).
--
-- Additive only. New tables, six DISABLED source policy rows and one wider permission basis.
-- `terms_silent_accepted` = no prohibiting clause was found in the store's published terms and
-- the operator accepted the risk (31 December 2026). It is NOT a permission from the store.

ALTER TABLE collection_source DROP CONSTRAINT IF EXISTS collection_source_permission_basis_check;
ALTER TABLE collection_source ADD CONSTRAINT collection_source_permission_basis_check
    CHECK (permission_basis IN ('verbal_reported', 'written_email_reported', 'declared_extended',
                                'written_agreement', 'public_feed', 'terms_silent_accepted'));

INSERT INTO collection_source
    (source, merchant_slug, min_interval_days, max_runs_per_month, run_window_days,
     initial_max_requests, refresh_max_requests, daily_max_requests, enabled, permission_basis,
     permission_note)
SELECT s, s, 0, NULL, 1, 500, 500, 5000, FALSE, 'terms_silent_accepted',
       'Sunucu toplayicisi (karar 0389): yayimlanan sartlarda yasak maddesi bulunmadi (otomatik tarama, '
       || 'hukuk incelemesi degil); magaza izni yok, risk isletici tarafindan kabul edildi (31 Aralik 2026).'
  FROM unnest(ARRAY['koton', 'beymen', 'dermoeczanem', 'damattween', 'king', 'fakir']) AS s
ON CONFLICT (source) DO NOTHING;

-- Product addresses known from store sitemaps: the local index demand is matched against.
CREATE TABLE IF NOT EXISTS crawl_url (
    source           TEXT        NOT NULL REFERENCES collection_source(source),
    external_id      TEXT        NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 200),
    url              TEXT        NOT NULL CHECK (char_length(url) <= 2048 AND url ~ '^https://'),
    -- Folded words from the address (and the title once read). Never user data.
    search_text      TEXT        NOT NULL,
    first_seen_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    next_fetch_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_fetched_at  TIMESTAMPTZ,
    last_outcome     TEXT,
    fail_count       SMALLINT    NOT NULL DEFAULT 0,
    -- Set when a user search matched this address; such rows are fetched first.
    demanded_at      TIMESTAMPTZ,
    -- Last values read, so a removed page can be reported as out of stock.
    last_title       TEXT,
    last_price_minor BIGINT      CHECK (last_price_minor IS NULL OR last_price_minor > 0),
    PRIMARY KEY (source, external_id)
);
CREATE INDEX IF NOT EXISTS crawl_url_due_idx ON crawl_url (source, next_fetch_at);
CREATE INDEX IF NOT EXISTS crawl_url_demanded_idx ON crawl_url (source, demanded_at)
    WHERE demanded_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS crawl_url_search_idx
    ON crawl_url USING gin (to_tsvector('simple', search_text));

CREATE TABLE IF NOT EXISTS crawl_store (
    source        TEXT        PRIMARY KEY REFERENCES collection_source(source),
    paused_until  TIMESTAMPTZ,
    pause_reason  TEXT,
    indexed_at    TIMESTAMPTZ,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A search the catalog could not answer. No user, session or IP is stored.
CREATE TABLE IF NOT EXISTS product_demand (
    id                 BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    query_key          TEXT        NOT NULL UNIQUE CHECK (char_length(query_key) BETWEEN 3 AND 120),
    status             TEXT        NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'queued', 'no_candidates')),
    request_count      INTEGER     NOT NULL DEFAULT 1 CHECK (request_count >= 1),
    matched_count      INTEGER     NOT NULL DEFAULT 0 CHECK (matched_count >= 0),
    first_requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_requested_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    processed_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS product_demand_pending_idx ON product_demand (id) WHERE status = 'pending';

GRANT SELECT, INSERT, UPDATE, DELETE ON crawl_url, crawl_store, product_demand TO arilla_app;
