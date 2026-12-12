-- kind: schema
-- 0143 — Kaynak urun anlik goruntusune cinsiyet / hedef kitle (docs/decisions/0289)
--
-- Moda kategori esleme icin Trendyol `product.gender` ve `product.webGender` HAM adlari saklanir
-- (anlam yorumu `services/ingest/classify/source_id.py audience`te): `gender.name` Kadin | Erkek |
-- Unisex, cinsiyetsiz urunde BOS; `webGender` "Cocuk" yas grubunu belirtir. Kimlik tek basina
-- guvenilmez (cinsiyetsiz urunde de 1), bu yuzden ad ayri kolonda tutulur.
--
-- Yalnizca ekleme; kolonlar NULL olabilir (eski satirlar ve eski eklenti yuklemeleri icin).
-- Tablo yalnizca-ekleme kalir (UPDATE/DELETE yetkisi yok). Geri alma: once kod; kolonlar zararsiz kalir.

ALTER TABLE source_product_snapshot
    ADD COLUMN IF NOT EXISTS gender_id SMALLINT
        CHECK (gender_id IS NULL OR gender_id >= 0),
    ADD COLUMN IF NOT EXISTS gender_label TEXT
        CHECK (gender_label IS NULL OR char_length(gender_label) <= 40),
    ADD COLUMN IF NOT EXISTS web_gender_id SMALLINT
        CHECK (web_gender_id IS NULL OR web_gender_id >= 0),
    ADD COLUMN IF NOT EXISTS web_gender_label TEXT
        CHECK (web_gender_label IS NULL OR char_length(web_gender_label) <= 40);
