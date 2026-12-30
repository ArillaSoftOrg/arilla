-- kind: schema
-- 0170 - ManiPuan asama 3: kazanim disi araliklar, sorun bildirimi, geri bildirim odulu, davet
-- incelemesi ve odul talebi (docs/decisions/0382). Hepsi varsayilan kapali bayraklarin arkasindadir.
-- Yalnizca ekleme. Geri alma: bayraklar kaldirilir; tablolar kalir.

-- Kullanicinin kazanamadigi aralik (MP kapali ya da salt okunur): bu araliktaki islem odenmez.
CREATE TABLE IF NOT EXISTS mp_pause (
    user_id     BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    paused_from TIMESTAMPTZ NOT NULL,
    paused_to   TIMESTAMPTZ,
    PRIMARY KEY (user_id, paused_from)
);
CREATE UNIQUE INDEX IF NOT EXISTS mp_pause_open ON mp_pause (user_id) WHERE paused_to IS NULL;

CREATE TABLE IF NOT EXISTS mp_report (
    id         BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    kind       TEXT        NOT NULL CHECK (kind IN ('match', 'price', 'link')),
    product_id BIGINT      NOT NULL REFERENCES product(id) ON DELETE CASCADE,
    status     TEXT        NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'approved', 'duplicate', 'rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at TIMESTAMPTZ,
    decided_by BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    CONSTRAINT mp_report_once UNIQUE (user_id, kind, product_id),
    CONSTRAINT mp_report_decision CHECK ((status = 'pending') = (decided_at IS NULL))
);
CREATE INDEX IF NOT EXISTS mp_report_status ON mp_report (status, created_at);

CREATE TABLE IF NOT EXISTS mp_feedback_award (
    feedback_id BIGINT      PRIMARY KEY REFERENCES feedback(id) ON DELETE CASCADE,
    kind        TEXT        NOT NULL CHECK (kind IN ('detailed', 'feature', 'bug')),
    decided_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_by  BIGINT      REFERENCES app_user(id) ON DELETE SET NULL
);

-- Yonetimin durdurdugu davet: yeni adim odenmez, odenenler karsi kayitla geri alinir.
CREATE TABLE IF NOT EXISTS mp_invite_block (
    referral_id BIGINT      PRIMARY KEY REFERENCES referral(id) ON DELETE CASCADE,
    status      TEXT        NOT NULL CHECK (status IN ('review', 'cancelled')),
    reason      TEXT        NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 300),
    decided_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_by  BIGINT      REFERENCES app_user(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS mp_redemption (
    id           BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id      BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    amount       INTEGER     NOT NULL CHECK (amount > 0),
    status       TEXT        NOT NULL DEFAULT 'reserved'
                     CHECK (status IN ('reserved', 'fulfilled', 'released', 'unknown')),
    request_key  TEXT        NOT NULL CHECK (char_length(request_key) BETWEEN 8 AND 80),
    -- Saglayicidaki islem referansi; kod ya da hediye ceki numarasi TUTULMAZ.
    provider_ref TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT mp_redemption_request UNIQUE (user_id, request_key)
);
