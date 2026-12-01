-- kind: schema
-- 0127 — Toplama ara deposunda urun ozellikleri (docs/decisions/0232)
--
-- Trendyol urun sayfasi bir ozellik tablosu tasir (islemci, RAM, depolama, garanti...). Bu
-- alanlar satici beyanidir ve guvenilir degildir (baslikla celisebilir); yalniz SAKLANIR,
-- fiyat ya da kimlik karari vermez. Anahtar -> deger (metin), en cok 40 cift, <= 8 KB.
--
-- Yalnizca ekleme; kolon NULL olabilir. Geri alma: once kod geri alinir; kolon zararsiz kalir.

ALTER TABLE catalog_intake_record
    ADD COLUMN IF NOT EXISTS attributes JSONB
    CHECK (attributes IS NULL OR (jsonb_typeof(attributes) = 'object'
                                  AND pg_column_size(attributes) <= 8192));
