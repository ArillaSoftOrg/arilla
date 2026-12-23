-- kind: schema
-- 0137 — Canli kur tablosu `fx_rate_live` (karar 0255)
--
-- YALNIZCA EKLEME. Yeni tablo; `fx_rate` (TCMB, gunluk) degismez ve resmi
-- yedek olarak kalir. Eski kod yeni tabloyu bilmez.
--
-- Neden ayri tablo: `fx_rate` tekilligi gunluk (`effective_date`); 15 dakikalik
-- veri oraya sigmaz. Burada tekillik saglayicinin `effective_at` zamanidir:
-- piyasa kapaliyken (hafta sonu) ayni deger tekrar yazilmaz.
--
-- `rate_kind` kolonu yok: saglayici gostergesel (indicative) orta piyasa kuru verir,
-- alis/satis farki icermez. Cevrilmis tutar kesin magaza satis fiyati degildir.
CREATE TABLE fx_rate_live (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source         TEXT        NOT NULL CHECK (source IN ('exchangerate_dev')),
    base           CHAR(3)     NOT NULL CHECK (base ~ '^[A-Z]{3}$'),
    quote          CHAR(3)     NOT NULL CHECK (quote ~ '^[A-Z]{3}$'),
    -- 1 birim `base` = `rate` birim `quote`.
    rate           NUMERIC(20, 8) NOT NULL CHECK (rate > 0),
    -- Saglayicinin bu kur icin bildirdigi gozlem zamani (`effective_at`).
    effective_at   TIMESTAMPTZ NOT NULL,
    fetched_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Saglayicinin piyasa durumu (or. open, weekend); bilinmeyen deger yazilabilir.
    market_session TEXT        CHECK (market_session IS NULL OR market_session ~ '^[a-z_]{2,24}$'),
    -- Capraz kur (saglayici iki bacaktan turetti); dogrudan gozlem degil.
    is_derived     BOOLEAN     NOT NULL DEFAULT FALSE,
    CONSTRAINT fx_rate_live_uniq UNIQUE (source, base, quote, effective_at)
);
CREATE INDEX fx_rate_live_latest_idx ON fx_rate_live (base, quote, effective_at DESC);

REVOKE UPDATE, DELETE, TRUNCATE ON fx_rate_live FROM arilla_app;
