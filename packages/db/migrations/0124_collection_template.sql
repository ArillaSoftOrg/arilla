-- kind: schema
-- 0124 — Toplama sablonlari (docs/decisions/0229)
--
-- Zamanlanmis Trendyol toplamasi (karar 0221 §B) yalniz "son kapanmis kosunun okunan sayfalari"ni
-- tekrarlayabiliyordu: yeni bir kategori eklenemiyor, sayfalama (`?pi=`) yoktu. Yonetici artik
-- panelde adlandirilmis adres sablonlari tanimlar; zamanlayici bunlari sirayla kullanir (en uzun
-- suredir calismayan once). Sablon yoksa onceki davranis aynen surer.
--
-- Sablon YALNIZ adres listesidir: kota, aralik, kosu butcesi ve izin kaynagin politikasindan
-- (`collection_source`) gelir; sablon bunlari gevsetemez. Sunucu kaynaga istek atmaz.
--
-- Yalnizca ekleme. Geri alma: once kod geri alinir; tablo zararsiz kalabilir.

CREATE TABLE IF NOT EXISTS collection_template (
    id              BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source          TEXT        NOT NULL REFERENCES collection_source(source),
    name            TEXT        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    -- Taban adresler (sorgu yok; `pi` sayfalari `pages_per_list` ile genisletilir).
    urls            TEXT[]      NOT NULL CHECK (cardinality(urls) BETWEEN 1 AND 500),
    -- Sayfa numarasi belirtilmemis liste adresi icin 1..N sayfa acilir (urun adresleri etkilenmez).
    pages_per_list  SMALLINT    NOT NULL DEFAULT 1 CHECK (pages_per_list BETWEEN 1 AND 10),
    enabled         BOOLEAN     NOT NULL DEFAULT TRUE,
    -- Zamanlayici bu sablonla son kosuyu actiginda yazilir; NULL = hic calismadi.
    last_run_at     TIMESTAMPTZ,
    updated_by      BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT collection_template_name_uniq UNIQUE (source, name)
);

CREATE INDEX IF NOT EXISTS collection_template_pick_idx
    ON collection_template (source, last_run_at NULLS FIRST, id) WHERE enabled;
