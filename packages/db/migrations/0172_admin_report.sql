-- kind: schema
-- 0172: generated usage reports (docs/decisions/0386).
--
-- A report is written once: its number, period, stored document and CSV, and the SHA-256 of
-- the CSV. A correction is a new version, never an edit. Aggregate counts only.
-- Additive: one new table, nothing existing changes.

CREATE TABLE admin_report (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    number             TEXT        NOT NULL UNIQUE,
    period_from        DATE        NOT NULL,
    period_to          DATE        NOT NULL,
    version            INTEGER     NOT NULL,
    definition_version SMALLINT    NOT NULL,
    generated_at       TIMESTAMPTZ NOT NULL,
    -- Account id of the generating admin; no foreign key so the report outlives the account.
    generated_by       BIGINT      NOT NULL,
    document           TEXT        NOT NULL,
    csv                TEXT        NOT NULL,
    sha256             TEXT        NOT NULL,
    CONSTRAINT admin_report_period_check CHECK (period_from <= period_to),
    CONSTRAINT admin_report_version_key UNIQUE (period_from, period_to, version),
    CONSTRAINT admin_report_sha256_check CHECK (sha256 ~ '^[0-9a-f]{64}$')
);

REVOKE UPDATE, DELETE, TRUNCATE ON admin_report FROM arilla_app;
