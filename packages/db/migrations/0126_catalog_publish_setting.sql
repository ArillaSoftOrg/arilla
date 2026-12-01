-- kind: schema
-- 0126 — Katalog yayin kotasi yonetimden (docs/decisions/0231)
--
-- `catalog_build auto` her kosuda en fazla `publish_limit` urunu `ready` -> `published` yapar.
-- Kota eskiden yalniz komut satirindaydi (`--publish-limit 300000`, systemd birimi). Bu tablo
-- magaza basina kalici kotayi tutar; satir varsa komut satirindaki degerin YERINE gecer.
-- Satir yoksa davranis degismez (komut satiri ya da kod varsayilani).
--
-- AliExpress icin 1.000.000 ile doger (kullanici karari, 1 Aralik 2026): 7,5 milyon `ready`
-- urun 300 binlik kotayla ~12 gunde yayina girerdi.
--
-- Yalnizca ekleme. Geri alma: once kod geri alinir; tablo zararsiz kalabilir (ya da satir silinir:
-- satir yoksa komut satiri degeri gecerlidir).

CREATE TABLE IF NOT EXISTS catalog_publish_setting (
    merchant_id    BIGINT      PRIMARY KEY REFERENCES merchant(id),
    publish_limit  INTEGER     NOT NULL CHECK (publish_limit BETWEEN 1000 AND 5000000),
    updated_by     BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO catalog_publish_setting (merchant_id, publish_limit)
SELECT id, 1000000 FROM merchant WHERE slug = 'aliexpress'
ON CONFLICT (merchant_id) DO NOTHING;
