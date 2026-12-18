-- kind: schema
-- 0149 — Trendler kategori ve tema sistemi: trend_term, trend_term_link, trend_term_ownership,
--        trend_classification (karar 0317, aşama 1)
--
-- YALNIZCA EKLEME. Yeni tablolar ve bir görünüm; `trend`, `trend_product` ve eski `trend.category`
-- değişmez. Tablolar BOŞ başlar: seed ve geri doldurma sonraki aşamadadır (0150+). Hiçbir kod henüz
-- okumaz ya da yazmaz; eski uygulama davranışı birebir aynıdır (`trend.category` tek gerçektir).
--
-- Model: `trend_term` (kind = category | theme) + `trend_term_link` (rol: kategori için primary |
-- secondary, tema için member). En çok BİR ana kategori kısmi UNIQUE indeksle; rol-kind uyumu bileşik
-- FK ve CHECK ile; slug/HTML kimlik çakışmaları CHECK ve UNIQUE ile (sayfadaki kimlikler:
-- trend-<slug>, trend-sekme-<slug>, trend-tema-<slug>, trend-tema-<slug>-baslik, trend-all).
--
-- Sahiplik: `trend_term_ownership` bir editörün koleksiyonun sınıflandırmasını devraldığının KALICI
-- kaydıdır. Uygulama rolünün (arilla_app) `trend_term_link` üzerindeki her yazma/silmesi aynı işlemde
-- koleksiyonu sahiplenir; geri doldurma ve eski-yazma senkronizasyonu (sonraki aşama) sahiplenilmiş
-- koleksiyona dokunmaz, bu yüzden editörün sildiği ilişki yeniden çalıştırmada geri gelmez. Sahiplik
-- kaydı silinemez/güncellenemez.
--
-- Yetkiler (arilla_app): trend_term SELECT/INSERT + UPDATE yalnız (label, sort_order, is_visible,
-- updated_at), DELETE yok (terim silinmez, gizlenir; slug ve kind değişmez). trend_term_link
-- SELECT/INSERT/DELETE + UPDATE yalnız (role, sort_order, source). trend_term_ownership SELECT/INSERT.
--
-- Geri alma: önce kod; tablolar zararsız kalır ve eski kod onlara bakmaz. Veri hiçbir geri almada
-- silinmez. (İsteğe bağlı şema geri alma: DROP VIEW trend_classification; DROP TABLE
-- trend_term_ownership, trend_term_link, trend_term — başka hiçbir şey bunlara bağlı değil.)

CREATE TABLE IF NOT EXISTS trend_term (
    id          BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind        TEXT        NOT NULL,
    slug        TEXT        NOT NULL,
    label       TEXT        NOT NULL,
    sort_order  INTEGER     NOT NULL DEFAULT 0,
    is_visible  BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT trend_term_kind_check CHECK (kind IN ('category', 'theme')),
    -- Tüm terimlerde tekil: kategori ile tema aynı slug'ı (aynı çapayı) paylaşamaz.
    CONSTRAINT trend_term_slug_uniq UNIQUE (slug),
    -- Bileşik FK hedefi: ilişki satırındaki kind, terimin kind'ı ile aynı olmak zorunda.
    CONSTRAINT trend_term_id_kind_uniq UNIQUE (id, kind),
    CONSTRAINT trend_term_slug_shape CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
                                            AND char_length(slug) <= 60),
    CONSTRAINT trend_term_label_shape CHECK (char_length(label) BETWEEN 1 AND 60
                                             AND label = btrim(label)),
    CONSTRAINT trend_term_sort_order_check CHECK (sort_order >= 0),
    -- Ayrılmış çapalar (eski bölüm bağlantıları ve sabit kimlikler).
    CONSTRAINT trend_term_slug_reserved CHECK (slug NOT IN
        ('featured', 'all', 'now', 'seasonal', 'moda', 'guzellik', 'genel')),
    -- Kategori kimlikleri (`trend-<slug>`, `trend-sekme-<slug>`) tema kimlikleriyle (`trend-tema-…`)
    -- çakışmasın; `ogrenci` yalnız tema slug'ıdır (#trend-tema-ogrenci bugünkü canlı kimliktir).
    CONSTRAINT trend_term_category_slug_ids CHECK (
        kind <> 'category'
        OR (slug <> 'ogrenci' AND slug NOT LIKE 'tema-%' AND slug NOT LIKE 'sekme-%')),
    -- Tema başlık kimliği (`trend-tema-<slug>-baslik`) başka temanın bölüm kimliğiyle çakışmasın.
    CONSTRAINT trend_term_theme_slug_ids CHECK (kind <> 'theme' OR slug NOT LIKE '%-baslik')
);

-- Sekme/şerit sırası: önce kind, sonra sort_order, eşitlikte id (deterministik).
CREATE INDEX IF NOT EXISTS trend_term_order_idx ON trend_term (kind, sort_order, id);

CREATE TABLE IF NOT EXISTS trend_term_link (
    trend_id    BIGINT      NOT NULL REFERENCES trend(id) ON DELETE CASCADE,
    term_id     BIGINT      NOT NULL,
    kind        TEXT        NOT NULL,
    role        TEXT        NOT NULL,
    -- Koleksiyonun kendi ilişkileri arasındaki gösterim sırası (ikincil kategoriler, temalar).
    sort_order  INTEGER     NOT NULL DEFAULT 0,
    -- 'migration' = geri doldurma, 'legacy_sync' = eski yönetim yazmasının yansıması (sonraki aşama),
    -- 'editor' = yönetim panelinden elle.
    source      TEXT        NOT NULL DEFAULT 'editor',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (trend_id, term_id),
    -- Terim silinemez (RESTRICT); kind terimle tutarlı olmak zorunda.
    CONSTRAINT trend_term_link_term_fk FOREIGN KEY (term_id, kind)
        REFERENCES trend_term (id, kind) ON DELETE RESTRICT,
    CONSTRAINT trend_term_link_role_check CHECK (
        (kind = 'category' AND role IN ('primary', 'secondary'))
        OR (kind = 'theme' AND role = 'member')),
    CONSTRAINT trend_term_link_sort_order_check CHECK (sort_order >= 0),
    CONSTRAINT trend_term_link_source_check CHECK (source IN ('editor', 'migration', 'legacy_sync'))
);

-- Bir koleksiyonun en çok bir ana kategorisi; ana kategori isteğe bağlı.
CREATE UNIQUE INDEX IF NOT EXISTS trend_term_link_one_primary_idx
    ON trend_term_link (trend_id) WHERE role = 'primary';
-- Ters yön: "bu terimdeki koleksiyonlar" ve terim silinirken FK taraması.
CREATE INDEX IF NOT EXISTS trend_term_link_term_idx ON trend_term_link (term_id, trend_id);

CREATE TABLE IF NOT EXISTS trend_term_ownership (
    trend_id    BIGINT      PRIMARY KEY REFERENCES trend(id) ON DELETE CASCADE,
    owned_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Uygulama rolünün ilişki yazması/silmesi koleksiyonu kalıcı olarak sahiplenir. Migration'lar ve
-- geri doldurma sahip rolle çalışır ve sahiplenmez. Koleksiyon silinirken (CASCADE) sahiplenilmez.
CREATE OR REPLACE FUNCTION trend_term_link_claim_ownership() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    tid BIGINT;
BEGIN
    IF TG_OP = 'DELETE' THEN
        tid := OLD.trend_id;
    ELSE
        tid := NEW.trend_id;
    END IF;
    IF current_user = 'arilla_app' AND EXISTS (SELECT 1 FROM trend WHERE id = tid) THEN
        INSERT INTO trend_term_ownership (trend_id) VALUES (tid) ON CONFLICT (trend_id) DO NOTHING;
    END IF;
    RETURN NULL;
END
$$;

DROP TRIGGER IF EXISTS trend_term_link_claim_ownership ON trend_term_link;
CREATE TRIGGER trend_term_link_claim_ownership
    AFTER INSERT OR UPDATE OR DELETE ON trend_term_link
    FOR EACH ROW EXECUTE FUNCTION trend_term_link_claim_ownership();

-- "Ana kategorisi yok ama ikincili var" ile "tamamen kategorisiz" ayrı durumlardır.
CREATE OR REPLACE VIEW trend_classification AS
SELECT t.id AS trend_id,
       CASE
           WHEN count(*) FILTER (WHERE l.role = 'primary') > 0 THEN 'primary'
           WHEN count(*) FILTER (WHERE l.role = 'secondary') > 0 THEN 'secondary_only'
           ELSE 'uncategorized'
       END AS category_state,
       (count(*) FILTER (WHERE l.role = 'secondary'))::int AS secondary_count,
       (count(*) FILTER (WHERE l.role = 'member'))::int AS theme_count,
       (o.trend_id IS NOT NULL) AS editor_owned
  FROM trend t
  LEFT JOIN trend_term_link l ON l.trend_id = t.id
  LEFT JOIN trend_term_ownership o ON o.trend_id = t.id
 GROUP BY t.id, o.trend_id;

COMMENT ON TABLE trend_term IS
    'Trendler kategori/tema terimi (kind). Silinmez, gizlenir; slug/kind değişmez. Karar 0317.';
COMMENT ON TABLE trend_term_link IS
    'Koleksiyon-terim ilişkisi: en çok bir primary kategori; secondary kategoriler; member temalar. Karar 0317.';
COMMENT ON TABLE trend_term_ownership IS
    'Editörün devrettiği koleksiyonlar; geri doldurma/senkronizasyon bunlara dokunmaz. Kalıcı. Karar 0317.';
COMMENT ON VIEW trend_classification IS
    'category_state: primary | secondary_only | uncategorized. Karar 0317.';

-- Yetkiler: varsayılan yetkiler (0010) tabloya tam DML verir; burada daraltılır.
REVOKE UPDATE, DELETE, TRUNCATE ON trend_term FROM arilla_app;
GRANT UPDATE (label, sort_order, is_visible, updated_at) ON trend_term TO arilla_app;

REVOKE UPDATE, TRUNCATE ON trend_term_link FROM arilla_app;
GRANT UPDATE (role, sort_order, source) ON trend_term_link TO arilla_app;

REVOKE UPDATE, DELETE, TRUNCATE ON trend_term_ownership FROM arilla_app;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON trend_classification FROM arilla_app;
