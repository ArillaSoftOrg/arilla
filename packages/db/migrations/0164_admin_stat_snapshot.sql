-- kind: schema
-- 0164: precomputed admin statistics (docs/decisions/0368).
--
-- Admin pages must not scan tables with tens of millions of rows on each open. A batch tool
-- computes the numbers and writes one row per section here; the request path only reads.
-- No personal data. Additive only; rolling back means the pages show "not computed yet".

CREATE TABLE IF NOT EXISTS admin_stat_snapshot (
    key         TEXT        PRIMARY KEY,
    payload     JSONB       NOT NULL,
    -- Start of the computation: relative windows ("last 24 hours") refer to this moment.
    computed_at TIMESTAMPTZ NOT NULL,
    duration_ms INTEGER     NOT NULL,
    CONSTRAINT admin_stat_snapshot_key_check CHECK (key ~ '^[a-z_]{1,40}$'),
    CONSTRAINT admin_stat_snapshot_duration_check CHECK (duration_ms >= 0)
);
