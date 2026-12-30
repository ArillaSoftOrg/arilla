-- kind: schema
-- 0167 - Hesabim ligleri: program durumu, kaynak hareketleri, hafta sonuclari, lig rozetleri
-- (docs/decisions/0381).
--
-- `LEAGUE_ENABLED` + `LEAGUE_USERS` arkasinda (varsayilan kapali). Sohbete FK YOK: sohbet 90 gunde
-- silinir, puan gecmisi silinmez. Ham sorgu, gorsel, URL tutulmaz; yalniz opak kaynak anahtari,
-- arama niyetinin tekillestirme imzasi (ozet) ve urun kimlikleri. Hesap silinince CASCADE ile gider.
-- Yalnizca ekleme. Geri alma: once kod (bayrak kapatilir); tablolar zararsiz kalir.

CREATE TABLE IF NOT EXISTS league_member (
    user_id      BIGINT      PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    joined_at    TIMESTAMPTZ NOT NULL,
    league       SMALLINT    NOT NULL DEFAULT 0 CHECK (league BETWEEN 0 AND 6),
    best_league  SMALLINT    NOT NULL DEFAULT 0 CHECK (best_league BETWEEN 0 AND 6),
    -- Son gosterilen haftalik sonuc; ayni mesaj ikinci kez gosterilmez.
    seen_week    DATE,
    -- Son uzlastirma ani ve haftalarin hangi hafta/kural icin kapatildigi (gereksiz tarama yapilmaz).
    reconciled_at TIMESTAMPTZ,
    settled_key   TEXT,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS league_event (
    id            BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id       BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    kind          TEXT        NOT NULL CHECK (kind IN ('research', 'save', 'alert', 'compare')),
    -- Kaynak olayin opak kimligi (or. `turn:<uuid>:<seq>`); ayni kaynak ikinci kez yazilmaz.
    source_key    TEXT        NOT NULL CHECK (char_length(source_key) BETWEEN 1 AND 120),
    -- Arastirmada niyet imzasinin ozeti, urun isleminde urun kimligi/ikilisi.
    dedupe_key    TEXT        NOT NULL CHECK (char_length(dedupe_key) BETWEEN 1 AND 600),
    product_ids   BIGINT[]    NOT NULL DEFAULT '{}',
    -- FALSE: ayni amacin ayni gun tekrari (aktif gun/sayac ve LP disinda).
    counted       BOOLEAN     NOT NULL DEFAULT TRUE,
    -- Gunluk LP hakki; tekil indeks gunluk ust siniri veritabaninda zorlar.
    slot          TEXT        CHECK (slot IN ('research_1', 'research_2', 'action')),
    lp            SMALLINT    NOT NULL CHECK (lp BETWEEN 0 AND 10),
    occurred_at   TIMESTAMPTZ NOT NULL,
    day           DATE        NOT NULL,
    week_start    DATE        NOT NULL,
    rules_version SMALLINT    NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT league_event_source UNIQUE (user_id, source_key),
    CONSTRAINT league_event_slot_lp CHECK ((slot IS NULL) = (lp = 0))
);
CREATE UNIQUE INDEX IF NOT EXISTS league_event_day_slot
    ON league_event (user_id, day, slot) WHERE slot IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS league_event_day_research
    ON league_event (user_id, day, dedupe_key) WHERE kind = 'research' AND counted;
-- Ayni urun (ya da ikili) omur boyu bir kez hak uretir.
CREATE UNIQUE INDEX IF NOT EXISTS league_event_action_once
    ON league_event (user_id, kind, dedupe_key) WHERE kind <> 'research';
CREATE INDEX IF NOT EXISTS league_event_week_idx ON league_event (user_id, week_start);

-- Karsilastirmanin kalici kaynagi: puan yazimi basarisiz olursa uzlastirma buradan telafi eder.
CREATE TABLE IF NOT EXISTS league_comparison (
    id          BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    product_ids BIGINT[]    NOT NULL CHECK (cardinality(product_ids) BETWEEN 2 AND 3),
    day         DATE        NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT league_comparison_once UNIQUE (user_id, day, product_ids)
);
CREATE INDEX IF NOT EXISTS league_comparison_recent ON league_comparison (user_id, created_at);

CREATE TABLE IF NOT EXISTS league_week (
    user_id       BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    week_start    DATE        NOT NULL,
    league_before SMALLINT    NOT NULL CHECK (league_before BETWEEN 0 AND 6),
    league_after  SMALLINT    NOT NULL CHECK (league_after BETWEEN 0 AND 6),
    lp            SMALLINT    NOT NULL CHECK (lp BETWEEN 0 AND 70),
    active_days   SMALLINT    NOT NULL CHECK (active_days BETWEEN 0 AND 7),
    keep_lp       SMALLINT    NOT NULL,
    promote_lp    SMALLINT,
    promote_days  SMALLINT,
    outcome       TEXT        NOT NULL CHECK (outcome IN ('promoted', 'held', 'demoted', 'exempt')),
    peak          BOOLEAN     NOT NULL DEFAULT FALSE,
    rules_version SMALLINT    NOT NULL,
    -- Gec gelen kaynakla yeniden hesaplanirsa artar.
    revision      INTEGER     NOT NULL DEFAULT 1,
    settled_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, week_start)
);

CREATE TABLE IF NOT EXISTS league_badge (
    user_id    BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    league     SMALLINT    NOT NULL CHECK (league BETWEEN 0 AND 6),
    reached_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, league)
);

-- Kaynak hareketi ve rozet eklenir, uygulama rolu degistiremez/silemez.
REVOKE UPDATE, DELETE, TRUNCATE ON league_event FROM arilla_app;
REVOKE UPDATE, DELETE, TRUNCATE ON league_badge FROM arilla_app;
