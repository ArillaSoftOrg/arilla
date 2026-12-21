-- kind: schema
-- 0157 — Harici (katalog disi) canli alisveris teklifleri icin cikis kaydi (karar 0322; CLAUDE.md kural 8)
--
-- YALNIZCA EKLEME. Yeni tablo; `click`, `offer`, `product`, `price_point` DEGISMEZ. Harici teklifin `offer` satiri
-- yoktur ve SAHTE `offer_id`/`offer` URETILMEZ: bu yuzden `click` degil bu tablo kullanilir.
-- SAKLANMAZ: tam URL, urun basligi, arama metni, saglayici belirteci/tutamaci, API anahtari, ham urun verisi, gorsel,
-- sohbet kimligi. Yalniz: opak referans (`lr_...`), mağaza ana makine adi, listedeki fiyat (kurus), saglayici kimligi.
-- Yetki: arilla_app yalniz SELECT/INSERT; UPDATE yalniz `user_id` kolonunda (hesap silinince kimliksizlestirme,
-- `click` ile ayni); DELETE/TRUNCATE yok. Tablo bos baslar; uretime yazim yok (bayraklar kapali).
-- Geri alma: once kod (CHAT_LIVE_OUTBOUND kapali kalir); tablo zararsiz kalir.

CREATE TABLE IF NOT EXISTS external_click (
    id             UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id        BIGINT      REFERENCES app_user(id),
    session_id     TEXT        NOT NULL CHECK (char_length(session_id) BETWEEN 8 AND 100),
    provider       TEXT        NOT NULL CHECK (provider IN ('serpapi_google_shopping', 'searchapi_google_shopping')),
    live_ref       TEXT        NOT NULL CHECK (live_ref ~ '^lr_[0-9a-f]{20}$'),
    link_kind      TEXT        NOT NULL CHECK (link_kind IN ('listed_store', 'alternative_store')),
    seller_host    TEXT        NOT NULL CHECK (char_length(seller_host) BETWEEN 4 AND 253
                                               AND seller_host ~ '^[a-z0-9.-]+$'),
    price_at_click BIGINT      CHECK (price_at_click IS NULL OR price_at_click >= 0),
    surface        TEXT        NOT NULL DEFAULT 'chat_live' CHECK (surface IN ('chat_live')),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS external_click_session_idx ON external_click (session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS external_click_time_idx ON external_click (created_at DESC);
CREATE INDEX IF NOT EXISTS external_click_user_idx ON external_click (user_id) WHERE user_id IS NOT NULL;

REVOKE UPDATE, DELETE, TRUNCATE ON external_click FROM arilla_app;
GRANT UPDATE (user_id) ON external_click TO arilla_app;
