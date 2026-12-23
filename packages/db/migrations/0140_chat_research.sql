-- kind: schema
-- 0140 — sohbet ici arastirma (docs/decisions/0273)
--
-- Arastirma `chat_turn` icine sigdirilmaz (60 sn kira, olay turu CHECK'leri): tur hemen kapanir,
-- arastirma ayni asistan mesajinin altinda surer. `CHAT_RESEARCH` kapaliyken tablolar bos kalir.
-- Sayfa metni SAKLANMAZ; yalniz kisa alintili bilgiler, kaynak adresleri ve rapor. Sohbet silinince
-- (90 gun saklama dahil) CASCADE ile gider.
--
-- GERIYE UYUMLU: yalniz yeni tablolar. Geri alma: once kod/bayrak; tablolar zararsiz kalir.

CREATE TABLE IF NOT EXISTS research_run (
    id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id  UUID        NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
    user_id          BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    user_message_seq INTEGER     NOT NULL,
    assistant_seq    INTEGER     NOT NULL,
    question         TEXT        NOT NULL,
    floor            TEXT        CHECK (floor IN ('light','full')),
    status           TEXT        NOT NULL DEFAULT 'queued'
                     CHECK (status IN ('queued','running','done','clarify','skipped','failed','cancelled')),
    -- plan: amac, olcutler, urunler. claims/report: yalniz status='done'.
    plan             JSONB,
    claims           JSONB,
    report           JSONB,
    clarify          TEXT,
    failure          TEXT,
    last_event_seq   INTEGER     NOT NULL DEFAULT 0,
    lease_until      TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at      TIMESTAMPTZ,
    CONSTRAINT research_run_message_unique UNIQUE (conversation_id, user_message_seq),
    CONSTRAINT research_run_question_check CHECK (char_length(question) BETWEEN 1 AND 1000)
);
CREATE INDEX IF NOT EXISTS research_run_user_idx ON research_run (user_id, status);

-- Yalniz gercekten olan adimlar (canli cizelge).
CREATE TABLE IF NOT EXISTS research_event (
    run_id     UUID        NOT NULL REFERENCES research_run(id) ON DELETE CASCADE,
    event_seq  INTEGER     NOT NULL,
    kind       TEXT        NOT NULL,
    payload    JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (run_id, event_seq)
);

-- Gunluk arastirma harcamasi (USD milyonda bir): kosu baslamadan en yuksek tahmin atomik ayrilir.
CREATE TABLE IF NOT EXISTS research_spend (
    day        DATE   PRIMARY KEY,
    usd_micros BIGINT NOT NULL CHECK (usd_micros >= 0)
);
