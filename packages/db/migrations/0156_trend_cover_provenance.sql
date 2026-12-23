-- kind: schema
-- 0156 — Trendler: yüklenen editoryal kapak, odak noktası ve kaynak/hak kaydı (karar 0318)
--
-- YALNIZCA EKLEME: dokuz boş olabilen kolon ve kısıtlar. `hero_image_url` DEĞİŞMEZ ve okuma yolu olmaya devam
-- eder; yeni kolonlar NULL iken (mevcut tüm kapaklar) davranış aynıdır: odak merkez, kaynak kaydı yok.
-- Eski kod kolonları okumaz ve yazmaz (kural 14); geri alma: kolonlar kullanılmadan kalır.
-- `arilla_app` yetkisi: 0010 varsayılan yetkileri `trend` için tablo düzeyinde UPDATE verir; ek GRANT gerekmez.
ALTER TABLE trend
    ADD COLUMN IF NOT EXISTS hero_media_key    TEXT,
    ADD COLUMN IF NOT EXISTS hero_media_width  INTEGER,
    ADD COLUMN IF NOT EXISTS hero_focal_x      REAL,
    ADD COLUMN IF NOT EXISTS hero_focal_y      REAL,
    ADD COLUMN IF NOT EXISTS hero_source_kind  TEXT,
    ADD COLUMN IF NOT EXISTS hero_source_note  TEXT,
    ADD COLUMN IF NOT EXISTS hero_license_ref  TEXT,
    ADD COLUMN IF NOT EXISTS hero_ai_provider  TEXT,
    ADD COLUMN IF NOT EXISTS hero_ai_model     TEXT;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trend_hero_focal_check') THEN
        ALTER TABLE trend ADD CONSTRAINT trend_hero_focal_check CHECK (
            (hero_focal_x IS NULL) = (hero_focal_y IS NULL)
            AND (hero_focal_x IS NULL
                 OR (hero_focal_x BETWEEN 0 AND 1 AND hero_focal_y BETWEEN 0 AND 1)));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trend_hero_media_key_check') THEN
        ALTER TABLE trend ADD CONSTRAINT trend_hero_media_key_check CHECK (
            hero_media_key IS NULL
            OR hero_media_key ~ '^trends/[a-z0-9][a-z0-9-]{0,63}/[0-9a-f]{32}[.](webp|avif)$');
    END IF;
    -- Master'ın gerçek piksel genişliği: `srcset` genişlik bildirimleri (480/960/master) bundan türetilir.
    -- Anahtarla birlikte dolu ya da boş.
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trend_hero_media_width_check') THEN
        ALTER TABLE trend ADD CONSTRAINT trend_hero_media_width_check CHECK (
            (hero_media_key IS NULL) = (hero_media_width IS NULL)
            AND (hero_media_width IS NULL OR hero_media_width BETWEEN 1 AND 4096));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trend_hero_source_kind_check') THEN
        ALTER TABLE trend ADD CONSTRAINT trend_hero_source_kind_check CHECK (
            hero_source_kind IS NULL
            OR hero_source_kind IN ('original', 'licensed', 'creator_supplied', 'ai_generated',
                                    'legacy_url'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trend_hero_text_check') THEN
        ALTER TABLE trend ADD CONSTRAINT trend_hero_text_check CHECK (
            (hero_source_note IS NULL
             OR (char_length(hero_source_note) BETWEEN 1 AND 300 AND hero_source_note = btrim(hero_source_note)))
            AND (hero_license_ref IS NULL
                 OR (char_length(hero_license_ref) BETWEEN 1 AND 200 AND hero_license_ref = btrim(hero_license_ref)))
            AND (hero_ai_provider IS NULL
                 OR (char_length(hero_ai_provider) BETWEEN 1 AND 60 AND hero_ai_provider = btrim(hero_ai_provider)))
            AND (hero_ai_model IS NULL
                 OR (char_length(hero_ai_model) BETWEEN 1 AND 80 AND hero_ai_model = btrim(hero_ai_model))));
    END IF;
    -- Tutarlılık: kapak yoksa kayıt yok; yüklenmiş dosya kaynak türü ister (legacy_url yüklenemez);
    -- AI kaydı yalnız ai_generated'da ve ikisi birlikte; lisanslı/içerik üreticisi hak referansı ister;
    -- kaynak türü yokken not/hak/AI kaydı olamaz.
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trend_hero_provenance_check') THEN
        ALTER TABLE trend ADD CONSTRAINT trend_hero_provenance_check CHECK (
            (hero_image_url IS NOT NULL
             OR (hero_media_key IS NULL AND hero_focal_x IS NULL AND hero_source_kind IS NULL
                 AND hero_source_note IS NULL AND hero_license_ref IS NULL
                 AND hero_ai_provider IS NULL AND hero_ai_model IS NULL))
            AND (hero_media_key IS NULL
                 OR (hero_source_kind IS NOT NULL AND hero_source_kind <> 'legacy_url'))
            AND ((hero_ai_provider IS NULL) = (hero_ai_model IS NULL))
            AND ((hero_ai_provider IS NOT NULL) = COALESCE(hero_source_kind = 'ai_generated', FALSE))
            AND (NOT COALESCE(hero_source_kind IN ('licensed', 'creator_supplied'), FALSE)
                 OR hero_license_ref IS NOT NULL)
            AND (hero_source_kind IS NOT NULL
                 OR (hero_source_note IS NULL AND hero_license_ref IS NULL)));
    END IF;
END $$;

COMMENT ON COLUMN trend.hero_media_key IS
    'Yüklenen kapak master''ının R2 anahtarı (trends/t<id>/<sha256[0:32]>.webp). NULL = dış URL ya da kapak yok. Karar 0318.';
COMMENT ON COLUMN trend.hero_media_width IS
    'Yüklenen kapak master''ının gerçek piksel genişliği; srcset genişlik bildirimleri bundan türer. hero_media_key ile birlikte dolu/boş. Karar 0318.';
COMMENT ON COLUMN trend.hero_source_kind IS
    'Kapak kaynak türü. legacy_url yalnız yüklenmemiş (dış URL) eski kapaklar içindir. Karar 0318.';
