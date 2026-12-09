-- kind: schema
-- 0139 — Cevrimdisi baslik turu denetimi `product_title_type` (karar 0261)
--
-- YALNIZCA EKLEME. Yeni tablo; `product` degismez. Neden ayri tablo: `product` ~25,8M satir ve sicak;
-- ona kolon yazmak her satiri yeniden yazar (WAL, karar 0185). Burada satir yalniz denetlenen urun
-- icin vardir; istek yolu PK ile okur.
--
-- Bir toplu is (services/ingest/title_audit) basligi Gemini'ye okutur, sonucu bir kez yazar
-- (CLAUDE.md kural 3); her cagri `api_usage`'a yazilir (kural 9). Istek yolunda model cagrisi YOK.
-- `title_hash` baslik degisince satirin bayat sayilmasini saglar. Satir bos ise urun denetlenmemistir
-- ve arama onu degistirmez.
--
-- GERIYE UYUMLU: yalniz yeni tablo. Geri alma: once kod (okuma bayragi kapali); tablo zararsiz kalir.

CREATE TABLE IF NOT EXISTS product_title_type (
    product_id      BIGINT      PRIMARY KEY REFERENCES product(id) ON DELETE CASCADE,
    product_type    TEXT        NOT NULL CHECK (char_length(product_type) BETWEEN 1 AND 80),
    product_role    TEXT        NOT NULL CHECK (product_role IN ('main', 'part', 'accessory', 'other')),
    type_confidence REAL        NOT NULL CHECK (type_confidence >= 0 AND type_confidence <= 1),
    model_version   TEXT        NOT NULL CHECK (char_length(model_version) BETWEEN 1 AND 80),
    title_hash      TEXT        NOT NULL CHECK (title_hash ~ '^[0-9a-f]{32}$'),
    classified_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- "Hangi urunler henuz denetlenmedi / eski modelle denetlendi" taramasi.
CREATE INDEX IF NOT EXISTS product_title_type_model_idx
    ON product_title_type (model_version, classified_at);
