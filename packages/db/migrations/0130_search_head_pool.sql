-- kind: schema
-- 0130 — bas isim aday havuzu (docs/decisions/0236; olcum: 0235)
--
-- Yaygin bas isimde ("kulaklik", "canta") metin aramasinin aday dali trigram GIN bitmap'ini butun
-- eslesmelerle kurar; uretimde surenin %87'si buradaydi (0235). Gece isi sik bas isimler icin aday
-- kumesini ONCEDEN hesaplar; istek yolu yalniz okur (kural 2). Bayrak `SEARCH_HEAD_POOL` kapaliyken
-- tablolar okunmaz.
--
-- Anahtar, istek yolundaki slot kosulunun (`retrievalArms`) kararli ozetidir: kosul degisirse anahtar
-- degisir, eski havuz kullanilmaz. Kisisel veri yok. Yalnizca ekleme; geri alma: bayrak kapatilir.

CREATE TABLE IF NOT EXISTS search_head_pool_key (
    key_hash     TEXT        PRIMARY KEY,
    term         TEXT        NOT NULL,
    condition    TEXT        NOT NULL,
    size_try     INTEGER     NOT NULL DEFAULT 0,
    size_foreign INTEGER     NOT NULL DEFAULT 0,
    built_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT search_head_pool_key_hash_check CHECK (key_hash ~ '^[0-9a-f]{16,64}$'),
    CONSTRAINT search_head_pool_key_text_check CHECK (
        char_length(term) BETWEEN 1 AND 120 AND char_length(condition) BETWEEN 1 AND 2000
    ),
    CONSTRAINT search_head_pool_key_size_check CHECK (size_try >= 0 AND size_foreign >= 0)
);

CREATE TABLE IF NOT EXISTS search_head_pool (
    key_hash    TEXT     NOT NULL REFERENCES search_head_pool_key(key_hash) ON DELETE CASCADE,
    -- 0 = TRY teklifli bolum (offer_count > 0), 1 = yurt disi bolum (offer_count = 0).
    part        SMALLINT NOT NULL,
    rank        INTEGER  NOT NULL,
    product_id  BIGINT   NOT NULL,
    PRIMARY KEY (key_hash, part, rank),
    CONSTRAINT search_head_pool_part_check CHECK (part IN (0, 1)),
    CONSTRAINT search_head_pool_rank_check CHECK (rank BETWEEN 1 AND 10000)
);
