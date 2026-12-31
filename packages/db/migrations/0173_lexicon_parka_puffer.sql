-- kind: data
-- 0173 — "parka" ve "puffer" mont / ceket grubuna eklenir (karar 0387)
--
-- "mont" aramasi sozlukte "ceket, kaban, jacket, coat" ile genisliyordu; Ingilizce baslikli parka ve puffer
-- montlar hicbirine uymadigi icin geride kaliyor, one takim ceketleri geliyordu. Yalniz ekleme; katalog
-- verisine ve semaya dokunmaz. Geri alma: ayni iki satiri silen yeni bir migration.

INSERT INTO lexicon (kind, surface, normalized) VALUES
    ('synonym', 'parka', 'ceket'),
    ('synonym', 'puffer', 'ceket')
ON CONFLICT (kind, surface) DO NOTHING;
