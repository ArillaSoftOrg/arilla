-- kind: schema
-- 0125 — Toplama sablonlarina sorgu listesi (docs/decisions/0230)
--
-- Tek toplama merkezi (karar 0230): Hepsiburada da kayitli sablonla zamanlanir. HB sorgu tabanli
-- (`/ara?q=`, karar 0117/0220) oldugu icin sablon adres degil ARAMA SORGULARI tasir. Bir sablon ya
-- adres listesidir (Trendyol, 0229) ya sorgu listesidir (HB); ikisi birden olamaz.
-- HB'de `pages_per_list` sorgu basina sayfa tavanidir.
--
-- Yalnizca ekleme + CHECK genisletme: eski satirlar (urls dolu, queries bos) yeni kurali saglar.
-- Geri alma: once kod geri alinir; kolon zararsiz kalabilir.

ALTER TABLE collection_template
    ADD COLUMN IF NOT EXISTS queries TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE collection_template DROP CONSTRAINT IF EXISTS collection_template_urls_check;
ALTER TABLE collection_template DROP CONSTRAINT IF EXISTS collection_template_items_check;
ALTER TABLE collection_template
    ADD CONSTRAINT collection_template_items_check CHECK (
        (cardinality(urls) BETWEEN 1 AND 500 AND cardinality(queries) = 0)
        OR (cardinality(urls) = 0 AND cardinality(queries) BETWEEN 1 AND 5000)
    );
