-- kind: schema
-- 0160 — Tematik vitrinler (karar 0358): vitrin = `trend_term(kind='theme')`, üyelik = `trend_term_link`.
--
-- YALNIZCA EKLEME. İkinci bir koleksiyon sistemi yoktur; koleksiyon ve ürün kopyalanmaz. Yeni kolonlar:
-- yayın durumu, yayın penceresi, arşiv, vitrin içi sıra ve tek satırlık görünür-vitrin sınırı.
-- Yeni ve mevcut her tema TASLAK başlar (`showcase_published = FALSE`); tema etiketi olarak davranışı
-- (kart üst satırı, sınıflandırma) değişmez. Eski kod bu kolonları okumaz ve yazmaz (kural 14).
-- Geri alma: önce kod; kolonlar kullanılmadan kalır.
SET LOCAL lock_timeout = '5s';

ALTER TABLE trend_term
    ADD COLUMN IF NOT EXISTS showcase_published   BOOLEAN     NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS showcase_from        TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS showcase_until       TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS showcase_archived_at TIMESTAMPTZ;

ALTER TABLE trend_term
    ADD CONSTRAINT trend_term_showcase_theme_only CHECK (
        kind = 'theme'
        OR (NOT showcase_published AND showcase_from IS NULL AND showcase_until IS NULL
            AND showcase_archived_at IS NULL)),
    ADD CONSTRAINT trend_term_showcase_window CHECK (
        showcase_from IS NULL OR showcase_until IS NULL OR showcase_from < showcase_until),
    ADD CONSTRAINT trend_term_showcase_archived CHECK (
        showcase_archived_at IS NULL OR NOT showcase_published);

GRANT UPDATE (showcase_published, showcase_from, showcase_until, showcase_archived_at)
    ON trend_term TO arilla_app;

-- Vitrin içi sıra; NULL = sıra verilmemiş (koleksiyonun genel `trend.sort_order` sırası).
ALTER TABLE trend_term_link
    ADD COLUMN IF NOT EXISTS showcase_position INTEGER
        CONSTRAINT trend_term_link_showcase_position_check
        CHECK (showcase_position IS NULL OR (showcase_position >= 0 AND kind = 'theme'));

GRANT UPDATE (showcase_position) ON trend_term_link TO arilla_app;

-- Aynı anda öne çıkarılan vitrin sayısı (tek satır).
CREATE TABLE IF NOT EXISTS trend_showcase_setting (
    id          BOOLEAN     PRIMARY KEY DEFAULT TRUE CHECK (id),
    max_visible INTEGER     NOT NULL DEFAULT 3 CHECK (max_visible BETWEEN 0 AND 10),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE trend_showcase_setting IS 'Trendler sayfasında aynı anda gösterilen tematik vitrin sayısı. Karar 0358.';

REVOKE DELETE, TRUNCATE ON trend_showcase_setting FROM arilla_app;
