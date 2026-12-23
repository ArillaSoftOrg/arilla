-- kind: schema
-- 0128 — sohbet tur kaydi, olay gunlugu ve sonuc snapshot'i (docs/decisions/0233)
--
-- `CHAT_TURN_V3` bayragi (varsayilan kapali) arkasinda kullanilir; bayrak kapaliyken tablolar bos
-- kalir. Mesaj metni tasinmaz. Konusma silinince CASCADE ile gider.
--
-- Fencing: turun her yazimi `lease_epoch = $mine` kosulludur (kod tarafi). Snapshot satiri aramadan
-- ONCE `state='computing'` ile talep edilir; unique kisit tek basina eszamanli aramayi engellemez.
--
-- Yalnizca ekleme. Geri alma: once kod geri alinir (bayrak kapatilir); tablolar zararsiz kalir.
--
-- Numara notu: bu dosya once `0127_chat_turn.sql` adiyla main'e girdi (#433) ve ayni dakikada baska
-- bir `0127_*` migration'i ile cakisti. Calistirici dosya adiyla izler; daha once 0127 adiyla
-- uygulandigi veritabaninda bu dosya yeniden kosar. Tum ifadeler `IF NOT EXISTS` / tekrar guvenli;
-- eski adla olusmus tabloya eksik kolon asagidaki `ADD COLUMN IF NOT EXISTS` ile eklenir.

CREATE TABLE IF NOT EXISTS chat_turn (
    id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id     UUID        NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
    -- Turu baslatan kullanici mesajinin `chat_message.seq` degeri.
    user_message_seq    INTEGER     NOT NULL,
    state               TEXT        NOT NULL DEFAULT 'received',
    -- Yonlendirici karari (model cagrisi gerekip gerekmedigi).
    route               TEXT,
    lease_owner         TEXT,
    lease_epoch         BIGINT      NOT NULL DEFAULT 0,
    lease_until         TIMESTAMPTZ,
    attempt             SMALLINT    NOT NULL DEFAULT 0,
    model_calls         SMALLINT    NOT NULL DEFAULT 0,
    cancel_requested_at TIMESTAMPTZ,
    -- Checkpoint: yorumlanmis niyet ve onu ureten cagrinin api_usage kimligi (FK yok: api_usage ayri yasam).
    intent              JSONB,
    intent_usage_id     BIGINT,
    last_event_seq      INTEGER     NOT NULL DEFAULT 0,
    outcome             TEXT,
    assistant_message_seq INTEGER,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at         TIMESTAMPTZ,
    CONSTRAINT chat_turn_user_message_unique UNIQUE (conversation_id, user_message_seq),
    CONSTRAINT chat_turn_state_check CHECK (state IN (
        'received', 'routed', 'interpreting', 'searching', 'results_ready', 'composing',
        'done', 'failed', 'cancelled', 'superseded'
    )),
    CONSTRAINT chat_turn_route_check CHECK (route IS NULL OR route IN (
        'structured_action', 'clarify_answer', 'view_change', 'product_question', 'free_text', 'link'
    )),
    CONSTRAINT chat_turn_outcome_check CHECK (outcome IS NULL OR outcome IN (
        'ok', 'partial', 'no_results', 'timeout', 'failed', 'clarify', 'answered',
        'cancelled', 'superseded'
    )),
    CONSTRAINT chat_turn_counts_check CHECK (
        lease_epoch >= 0 AND attempt BETWEEN 0 AND 20 AND model_calls BETWEEN 0 AND 10
        AND last_event_seq >= 0 AND user_message_seq >= 1
    ),
    CONSTRAINT chat_turn_lease_owner_check CHECK (
        lease_owner IS NULL OR char_length(lease_owner) <= 80
    ),
    CONSTRAINT chat_turn_intent_check CHECK (
        intent IS NULL OR (jsonb_typeof(intent) = 'object' AND pg_column_size(intent) <= 8192)
    ),
    CONSTRAINT chat_turn_terminal_check CHECK (
        (state IN ('done', 'failed', 'cancelled', 'superseded')) = (finished_at IS NOT NULL)
    )
);

-- Kurtarma supurucusu: biten turlar indekste yok.
CREATE INDEX IF NOT EXISTS chat_turn_open_lease_idx
    ON chat_turn (lease_until)
    WHERE state NOT IN ('done', 'failed', 'cancelled', 'superseded');
CREATE INDEX IF NOT EXISTS chat_turn_conversation_idx
    ON chat_turn (conversation_id, user_message_seq DESC);
-- Olay saklama (7 gun) icin biten turlar.
CREATE INDEX IF NOT EXISTS chat_turn_finished_idx
    ON chat_turn (finished_at)
    WHERE finished_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS chat_turn_event (
    turn_id     UUID        NOT NULL REFERENCES chat_turn(id) ON DELETE CASCADE,
    event_seq   INTEGER     NOT NULL,
    kind        TEXT        NOT NULL,
    payload     JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (turn_id, event_seq),
    CONSTRAINT chat_turn_event_seq_check CHECK (event_seq >= 1),
    CONSTRAINT chat_turn_event_kind_check CHECK (kind IN (
        'stage', 'clarify', 'results', 'block', 'actions', 'partial_error', 'done'
    )),
    CONSTRAINT chat_turn_event_payload_check CHECK (
        jsonb_typeof(payload) = 'object' AND pg_column_size(payload) <= 32768
    )
);

-- Olay eklenir, degistirilmez; saklama silmesi DELETE ile yapilir.
REVOKE UPDATE ON chat_turn_event FROM arilla_app;

CREATE TABLE IF NOT EXISTS chat_turn_result (
    turn_id            UUID        NOT NULL REFERENCES chat_turn(id) ON DELETE CASCADE,
    -- Siralama + sayfa penceresi kimligi (or. `secilen:1`).
    view_key           TEXT        NOT NULL,
    state              TEXT        NOT NULL DEFAULT 'computing',
    -- Talep belirteci: tur kirasi icinde `lease_epoch`, tur bittikten sonraki gorunumlerde rastgele.
    computed_by_epoch  BIGINT      NOT NULL,
    -- Son talep zamani; kirasiz gorunum talebinde bayatlik buradan olculur.
    claimed_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Surum damgalari: query_hash, intent_hash, resolver_version, search_version...
    versions           JSONB       NOT NULL DEFAULT '{}'::jsonb,
    -- Siralı kartlar: [{productId, offerId, priceKurus, currency, rank}]; metin yok.
    items              JSONB,
    total              INTEGER,
    total_kind         TEXT,
    store_count        INTEGER,
    outcome            TEXT,
    price_observed_at  TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at       TIMESTAMPTZ,
    PRIMARY KEY (turn_id, view_key),
    CONSTRAINT chat_turn_result_view_key_check CHECK (view_key ~ '^[a-z_]{1,24}:[0-9]{1,4}$'),
    CONSTRAINT chat_turn_result_state_check CHECK (state IN ('computing', 'ready', 'failed')),
    CONSTRAINT chat_turn_result_total_kind_check CHECK (
        total_kind IS NULL OR total_kind IN ('exact', 'at_least', 'truncated')
    ),
    CONSTRAINT chat_turn_result_outcome_check CHECK (outcome IS NULL OR outcome IN (
        'ok', 'partial', 'no_results', 'timeout', 'failed'
    )),
    CONSTRAINT chat_turn_result_versions_check CHECK (
        jsonb_typeof(versions) = 'object' AND pg_column_size(versions) <= 2048
    ),
    CONSTRAINT chat_turn_result_items_check CHECK (
        items IS NULL OR (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) <= 96
                          AND pg_column_size(items) <= 65536)
    ),
    CONSTRAINT chat_turn_result_counts_check CHECK (
        computed_by_epoch >= 0 AND (total IS NULL OR total >= 0)
        AND (store_count IS NULL OR store_count >= 0)
    ),
    -- `ready` satiri tam olmalidir; yarim yazilmis snapshot okunamaz.
    CONSTRAINT chat_turn_result_ready_check CHECK (
        state <> 'ready'
        OR (items IS NOT NULL AND total IS NOT NULL AND outcome IS NOT NULL
            AND completed_at IS NOT NULL)
    )
);

-- 0127 adiyla olusturulmus tabloda eksik kolon (tekrar guvenli).
ALTER TABLE chat_turn_result
    ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ NOT NULL DEFAULT now();
