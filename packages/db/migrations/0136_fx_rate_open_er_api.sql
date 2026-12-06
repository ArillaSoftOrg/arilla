-- kind: schema
-- 0136 — fx_rate'e ikinci kaynak: open_er_api (karar 0255)
--
-- GERIYE UYUMLU: yalniz `source` CHECK'i genisler. Eski kod 'tcmb' satirlarini
-- okumaya devam eder; yeni kaynak yazilana kadar tabloda degisiklik yoktur.
ALTER TABLE fx_rate DROP CONSTRAINT fx_rate_source_check;
ALTER TABLE fx_rate ADD CONSTRAINT fx_rate_source_check
    CHECK (source IN ('tcmb', 'open_er_api'));
