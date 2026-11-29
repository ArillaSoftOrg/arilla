-- kind: schema
-- 0122 — negatif eslesme kural seti, surumleri, adaylari, urun rolu ve sayaclari (docs/decisions/0225)
--
-- Kural kelime degil iliskidir: urun TURU (search_rule_type) evrensel aksesuar SINIFINA
-- (search_rule_class) kural (search_negative_rule) ile baglanir; yuzeyler (tr/en/de) ayri tabloda.
-- Bu dort tablo TASLAKTIR: yonetim paneli duzenler (row_version ile iyimser kilit). Arama istek
-- yolu taslagi OKUMAZ; yalniz search_rule_set'teki etkin, derlenmis anlik goruntuyu okur. Yayin tek
-- islemde yeni surum satiri yazar ve onu etkinlestirir; geri alma onceki surumu etkinlestirir.
-- Etkin surum yoksa uygulama koddaki yerlesik seti (surum 0) kullanir: tablolar bos kalabilir.
--
-- search_rule_candidate: Python madencilik isinin onerileri (services/ingest). Onay = taslak satiri.
-- product_search_role: Python toplu isinin urun basina rolu; YALNIZ rol > 0 yazilir (yokluk = ana
--   urun), boylece tablo katalogdan kucuk kalir ve product satirina yazilmaz (WAL, karar 0185).
-- search_rule_day: kural basina gunluk sayac; sorgu metni YOK (KVKK).
--
-- Yalnizca ekleme; mevcut tablolara dokunmaz. Geri alma: once kod (SEARCH_RULES_MODE=off), tablolar
-- zararsiz kalabilir.

CREATE TABLE IF NOT EXISTS search_rule_type (
    id          TEXT        PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9_]{1,39}$'),
    enabled     BOOLEAN     NOT NULL DEFAULT TRUE,
    note        TEXT        CHECK (note IS NULL OR char_length(note) <= 200),
    row_version INTEGER     NOT NULL DEFAULT 1 CHECK (row_version > 0),
    updated_by  BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS search_rule_class (
    id          TEXT        PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9_]{1,39}$'),
    kind        TEXT        NOT NULL
                CHECK (kind IN ('accessory', 'part', 'consumable', 'sample', 'empty_container', 'cover')),
    enabled     BOOLEAN     NOT NULL DEFAULT TRUE,
    note        TEXT        CHECK (note IS NULL OR char_length(note) <= 200),
    row_version INTEGER     NOT NULL DEFAULT 1 CHECK (row_version > 0),
    updated_by  BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Yuzey: ya bir ture ya bir sinifa aittir. surface katlanmis bicimdedir (foldForMatch).
CREATE TABLE IF NOT EXISTS search_rule_surface (
    id          BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    type_id     TEXT        REFERENCES search_rule_type(id) ON DELETE CASCADE,
    class_id    TEXT        REFERENCES search_rule_class(id) ON DELETE CASCADE,
    lang        TEXT        NOT NULL CHECK (lang IN ('tr', 'en', 'de')),
    surface     TEXT        NOT NULL CHECK (surface ~ '^[a-z0-9äß]+( [a-z0-9äß]+){0,3}$'),
    match       TEXT        NOT NULL CHECK (match IN ('word', 'stem', 'suffix')),
    strength    TEXT        NOT NULL DEFAULT 'weak' CHECK (strength IN ('strong', 'weak')),
    enabled     BOOLEAN     NOT NULL DEFAULT TRUE,
    source      TEXT        NOT NULL CHECK (source IN ('builtin', 'manual', 'mined')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT search_rule_surface_owner CHECK ((type_id IS NULL) <> (class_id IS NULL)),
    CONSTRAINT search_rule_surface_suffix_single CHECK (match <> 'suffix' OR position(' ' IN surface) = 0),
    CONSTRAINT search_rule_surface_uniq UNIQUE NULLS NOT DISTINCT (type_id, class_id, lang, surface, match)
);
CREATE INDEX IF NOT EXISTS search_rule_surface_class_idx ON search_rule_surface (class_id);

CREATE TABLE IF NOT EXISTS search_negative_rule (
    id                BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- NULL: her turde (global); yalniz sinifin strong yuzeyleri uygulanir.
    type_id           TEXT        REFERENCES search_rule_type(id) ON DELETE CASCADE,
    class_id          TEXT        NOT NULL REFERENCES search_rule_class(id) ON DELETE CASCADE,
    behavior          TEXT        NOT NULL
                      CHECK (behavior IN ('soft_penalty', 'conditional_exclude', 'hard_exclude')),
    min_main_in_pool  SMALLINT    CHECK (min_main_in_pool BETWEEN 1 AND 100),
    enabled           BOOLEAN     NOT NULL DEFAULT TRUE,
    source            TEXT        NOT NULL CHECK (source IN ('builtin', 'manual', 'mined')),
    evidence          JSONB,
    row_version       INTEGER     NOT NULL DEFAULT 1 CHECK (row_version > 0),
    updated_by        BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT search_negative_rule_conditional_k
        CHECK (behavior <> 'conditional_exclude' OR min_main_in_pool IS NOT NULL),
    CONSTRAINT search_negative_rule_uniq UNIQUE NULLS NOT DISTINCT (type_id, class_id)
);

-- Yayinlanmis surumler. compiled: istek yolunun okudugu anlik goruntu (turler, siniflar, kurallar).
-- Tek etkin surum; yayinlanan icerik degistirilmez (yalniz state degisir).
CREATE TABLE IF NOT EXISTS search_rule_set (
    version       INTEGER     PRIMARY KEY CHECK (version > 0),
    state         TEXT        NOT NULL CHECK (state IN ('active', 'retired')),
    compiled      JSONB       NOT NULL,
    content_hash  TEXT        NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
    rule_count    INTEGER     NOT NULL CHECK (rule_count >= 0),
    published_by  BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    published_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    note          TEXT        CHECK (note IS NULL OR char_length(note) <= 500)
);
CREATE UNIQUE INDEX IF NOT EXISTS search_rule_set_one_active
    ON search_rule_set ((state)) WHERE state = 'active';

CREATE TABLE IF NOT EXISTS search_rule_candidate (
    id            BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    type_id       TEXT        NOT NULL,
    class_id      TEXT,
    lang          TEXT        NOT NULL CHECK (lang IN ('tr', 'en', 'de')),
    surface       TEXT        NOT NULL CHECK (surface ~ '^[a-z0-9äß]+( [a-z0-9äß]+){0,3}$'),
    -- destek, uyumluluk isareti kaldiraci, fiyat orani, ornek urun kimlikleri (en cok 20).
    stats         JSONB       NOT NULL,
    score         REAL        NOT NULL,
    status        TEXT        NOT NULL DEFAULT 'proposed'
                  CHECK (status IN ('proposed', 'accepted', 'rejected', 'stale')),
    miner_version SMALLINT    NOT NULL CHECK (miner_version > 0),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_by    BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    decided_at    TIMESTAMPTZ,
    CONSTRAINT search_rule_candidate_uniq UNIQUE (type_id, lang, surface)
);
CREATE INDEX IF NOT EXISTS search_rule_candidate_open_idx
    ON search_rule_candidate (status, score DESC) WHERE status = 'proposed';

CREATE TABLE IF NOT EXISTS product_search_role (
    product_id        BIGINT      PRIMARY KEY REFERENCES product(id) ON DELETE CASCADE,
    -- 1 aksesuar, 2 parca, 3 sarf/yedek, 4 numune, 5 bos kap, 6 ortu/kilif (0 yazilmaz: ana urun).
    role              SMALLINT    NOT NULL CHECK (role BETWEEN 1 AND 6),
    host_type         TEXT,
    class_id          TEXT,
    confidence        SMALLINT    NOT NULL CHECK (confidence BETWEEN 0 AND 100),
    rule_set_version  INTEGER     NOT NULL CHECK (rule_set_version >= 0),
    computed_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_search_role_version_idx
    ON product_search_role (rule_set_version);

CREATE TABLE IF NOT EXISTS search_rule_day (
    day               DATE        NOT NULL,
    rule_set_version  INTEGER     NOT NULL CHECK (rule_set_version >= 0),
    -- '' : plan duzeyi (kip, olumsuzluk, istisna) sayaci.
    rule_id           TEXT        NOT NULL DEFAULT '' CHECK (char_length(rule_id) <= 80),
    path              TEXT        NOT NULL CHECK (path IN ('text', 'semantic', 'hybrid', 'shadow')),
    outcome           TEXT        NOT NULL CHECK (outcome ~ '^[a-z_]{2,40}$'),
    n                 BIGINT      NOT NULL DEFAULT 0 CHECK (n >= 0),
    PRIMARY KEY (day, rule_set_version, rule_id, path, outcome)
);
