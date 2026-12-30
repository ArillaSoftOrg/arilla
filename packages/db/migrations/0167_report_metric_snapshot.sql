-- kind: schema
-- 0167: aggregate usage statistics kept after raw rows expire (docs/decisions/0378).
--
-- Conversations and the anonymous search summary are deleted after 90 days. The daily
-- cleanup job writes one number per period, metric and segment here before it deletes.
-- Counts only: no account id, e-mail, IP or query text. Append-only for the application.
-- Additive; rolling back means the cleanup job stops writing and the table stays.

CREATE TABLE IF NOT EXISTS report_metric_snapshot (
    period_kind        TEXT        NOT NULL,
    -- Europe/Istanbul calendar day; first day of the month; for 'total' the last day included
    -- in a count that starts at the first record.
    period_start       DATE        NOT NULL,
    metric             TEXT        NOT NULL,
    -- 'all'; by account role at computation time: 'external' (user) or 'staff'; 'guest' (no account).
    segment            TEXT        NOT NULL,
    value              BIGINT      NOT NULL,
    definition_version SMALLINT    NOT NULL,
    computed_at        TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (period_kind, period_start, metric, segment, definition_version),
    CONSTRAINT report_metric_snapshot_period_check CHECK (period_kind IN ('day', 'month', 'total')),
    CONSTRAINT report_metric_snapshot_metric_check CHECK (metric ~ '^[a-z_]{1,48}$'),
    CONSTRAINT report_metric_snapshot_segment_check CHECK (segment IN ('all', 'external', 'staff', 'guest')),
    CONSTRAINT report_metric_snapshot_value_check CHECK (value >= 0)
);

REVOKE UPDATE, DELETE, TRUNCATE ON report_metric_snapshot FROM arilla_app;
