-- kind: schema
-- 0134 — sohbet tur metrikleri ve model cagrisi suresi (docs/decisions/0244)
--
-- Sohbet asistani plani 0b: tur basina asama sureleri, model cagri sayisi ve token kalici yazilir;
-- yonetimde p50/p95/p99 karti bunlari okur. Yalniz sayi: mesaj metni, sorgu ya da kimlik yok
-- (`turn_id` konusmaya bagli; konusma silinince CASCADE ile gider). 90 gun saklama (cleanup).
--
-- `api_usage.latency_ms`: HTTP denemesinin suresi; eski satirlarda NULL. Yalnizca ekleme.

CREATE TABLE IF NOT EXISTS chat_turn_metric (
    id             BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- turn: model turu; action: modelsiz aksiyon; view: sonuc snapshot aramasi.
    kind           TEXT        NOT NULL,
    turn_id        UUID        REFERENCES chat_turn(id) ON DELETE CASCADE,
    route          TEXT,
    outcome        TEXT,
    -- {"gemini": 1320, "search": 840, "persist": 12, "total": 2210, ...} (ms, tam sayi)
    stage_ms       JSONB       NOT NULL DEFAULT '{}'::jsonb,
    model_calls    SMALLINT    NOT NULL DEFAULT 0,
    input_tokens   INTEGER     NOT NULL DEFAULT 0,
    output_tokens  INTEGER     NOT NULL DEFAULT 0,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chat_turn_metric_kind_check CHECK (kind IN ('turn', 'action', 'view')),
    CONSTRAINT chat_turn_metric_text_check CHECK (
        (route IS NULL OR char_length(route) <= 40) AND (outcome IS NULL OR char_length(outcome) <= 40)
    ),
    CONSTRAINT chat_turn_metric_stage_check CHECK (
        jsonb_typeof(stage_ms) = 'object' AND pg_column_size(stage_ms) <= 2048
    ),
    CONSTRAINT chat_turn_metric_counts_check CHECK (
        model_calls BETWEEN 0 AND 10 AND input_tokens >= 0 AND output_tokens >= 0
    )
);

CREATE INDEX IF NOT EXISTS chat_turn_metric_created_idx ON chat_turn_metric (created_at);
CREATE INDEX IF NOT EXISTS chat_turn_metric_kind_created_idx ON chat_turn_metric (kind, created_at DESC);
CREATE INDEX IF NOT EXISTS chat_turn_metric_turn_idx ON chat_turn_metric (turn_id) WHERE turn_id IS NOT NULL;

ALTER TABLE api_usage ADD COLUMN IF NOT EXISTS latency_ms INTEGER;
ALTER TABLE api_usage DROP CONSTRAINT IF EXISTS api_usage_latency_check;
ALTER TABLE api_usage ADD CONSTRAINT api_usage_latency_check
    CHECK (latency_ms IS NULL OR latency_ms BETWEEN 0 AND 600000) NOT VALID;
