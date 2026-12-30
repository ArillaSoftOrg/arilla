-- kind: schema
-- 0168 - ManiPuan: program durumu, silinmeyen MP hareket defteri, basarimlar (docs/decisions/0375).
--
-- `MP_ENABLED` + `MP_USERS` arkasinda (varsayilan kapali; lig bayragi da gerekir). Defter yalniz
-- eklenir; duzeltme karsi kayitla yapilir. Ham sorgu, gorsel, URL tutulmaz. Hesap silinince CASCADE.
-- Yalnizca ekleme. Geri alma: MP_ENABLED kaldirilir (ya da `readonly`); tablolar kalir.

ALTER TABLE league_event ADD COLUMN IF NOT EXISTS flavor TEXT
    CHECK (flavor IN ('text', 'image', 'link'));

CREATE TABLE IF NOT EXISTS mp_member (
    user_id     BIGINT      PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    joined_at   TIMESTAMPTZ NOT NULL,
    synced_at   TIMESTAMPTZ,
    -- Kapatilan son bildirimin defter kimligi.
    seen_ledger BIGINT      NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS mp_ledger (
    id         BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    -- Ayni hak ikinci kez odenmez: or. `once:first_save`, `daily:2026-01-02:research_1`.
    award_key  TEXT        NOT NULL CHECK (char_length(award_key) BETWEEN 1 AND 120),
    category   TEXT        NOT NULL CHECK (category IN
                   ('one_time', 'daily', 'streak', 'contribution', 'achievement', 'invite', 'purchase',
                    'spend', 'reversal')),
    amount     INTEGER     NOT NULL CHECK (amount <> 0),
    day        DATE        NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT mp_ledger_award UNIQUE (user_id, award_key),
    CONSTRAINT mp_ledger_sign CHECK ((category IN ('spend', 'reversal')) = (amount < 0))
);
CREATE INDEX IF NOT EXISTS mp_ledger_user_day ON mp_ledger (user_id, day);

CREATE TABLE IF NOT EXISTS mp_achievement (
    user_id     BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    key         TEXT        NOT NULL,
    unlocked_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, key)
);

REVOKE UPDATE, DELETE, TRUNCATE ON mp_ledger FROM arilla_app;
REVOKE UPDATE, DELETE, TRUNCATE ON mp_achievement FROM arilla_app;
