-- kind: schema
-- 0142 — Kaynak urun anlik goruntusu: izinli zengin urun bilgisi (docs/decisions/0285)
--
-- Trendyol urun sayfasindan okunan izinli alan alt kumesi (kategori kimlik zinciri, marka kimlikleri,
-- productCode, ozellik satirlari kimlikleriyle, varyantlar ve ham barkodlar, satici aciklamasi)
-- toplama kosusu basina bir satir olarak SAKLANIR. Ham (kaynaga yakin) ve turetilmis (normalize
-- skaler kolonlar, celiski bayraklari) ayni satirda, kokenle birlikte durur. Tum `product` JSON'u
-- SAKLANMAZ; satici, diger teklifler, stok ve kisisel veriler hic alinmaz.
--
-- Yalnizca ekleme: UPDATE/DELETE/TRUNCATE uygulama rolunden kaldirilir (duzeltme = yeni satir).
-- Yeni tablo; mevcut hicbir tabloya dokunulmaz. Geri alma: once kod geri alinir; tablo zararsiz kalir.

CREATE TABLE IF NOT EXISTS source_product_snapshot (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id                  BIGINT      NOT NULL REFERENCES collection_run(id),
    source                  TEXT        NOT NULL CHECK (char_length(source) BETWEEN 1 AND 40),
    external_id             TEXT        NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 200),
    observed_at             TIMESTAMPTZ NOT NULL,
    -- Cikarici ve celiski kurali surumleri: ayni sayfa farkli surumle farkli sonuc verebilir.
    extractor_version       SMALLINT    NOT NULL CHECK (extractor_version >= 1),
    rule_version            SMALLINT    NOT NULL CHECK (rule_version >= 1),
    -- Izinli alt kumenin kanonik ozeti: ayni icerik tekrar geldiginde degisiklik anlasilir.
    content_hash            CHAR(64)    NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
    -- Normalize skalerler. productCode MPN DEGILDIR; barkod GTIN varsayilmaz (variants'ta).
    product_code            TEXT        CHECK (product_code IS NULL OR char_length(product_code) <= 100),
    group_external_id       TEXT        CHECK (group_external_id IS NULL OR group_external_id ~ '^[0-9]{1,20}$'),
    brand_external_id       BIGINT      CHECK (brand_external_id IS NULL OR brand_external_id >= 0),
    web_brand_external_id   BIGINT      CHECK (web_brand_external_id IS NULL OR web_brand_external_id >= 0),
    web_brand_url           TEXT        CHECK (web_brand_url IS NULL OR char_length(web_brand_url) <= 200),
    -- Entegrasyon agaciyla (external_category) eslesen kimlikler; web kategorisi AYRIDIR.
    category_external_id    BIGINT      CHECK (category_external_id IS NULL OR category_external_id >= 0),
    category_id_path        BIGINT[]    NOT NULL DEFAULT '{}' CHECK (cardinality(category_id_path) <= 12),
    category_name_path      TEXT[]      NOT NULL DEFAULT '{}' CHECK (cardinality(category_name_path) <= 12),
    web_category_path       JSONB       NOT NULL DEFAULT '[]'::jsonb
                            CHECK (jsonb_typeof(web_category_path) = 'array'),
    has_html_content        BOOLEAN,
    slicing                 JSONB       CHECK (slicing IS NULL OR jsonb_typeof(slicing) = 'object'),
    -- Kaynaga yakin satirlar (kimliklerle). Koken: product.attributes[] / product.variants[].
    attributes              JSONB       NOT NULL DEFAULT '[]'::jsonb
                            CHECK (jsonb_typeof(attributes) = 'array' AND jsonb_array_length(attributes) <= 80),
    variants                JSONB       NOT NULL DEFAULT '[]'::jsonb
                            CHECK (jsonb_typeof(variants) = 'array' AND jsonb_array_length(variants) <= 60),
    -- Yalniz saticinin aciklamasi (duz metin). JSON-LD/meta sablonu ve Trendyol SEO metni ALINMAZ.
    description_text        TEXT        CHECK (description_text IS NULL OR char_length(description_text) <= 8000),
    description_hash        CHAR(64)    CHECK (description_hash IS NULL OR description_hash ~ '^[0-9a-f]{64}$'),
    -- Baslik - ozellik celiskileri (kural tabanli); hicbir alan otomatik ustun sayilmaz.
    consistency_flags       JSONB       NOT NULL DEFAULT '[]'::jsonb
                            CHECK (jsonb_typeof(consistency_flags) = 'array'),
    received_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT source_product_snapshot_run_external_uniq UNIQUE (run_id, external_id)
);

CREATE INDEX IF NOT EXISTS source_product_snapshot_product_idx
    ON source_product_snapshot (source, external_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS source_product_snapshot_category_idx
    ON source_product_snapshot (source, category_external_id)
    WHERE category_external_id IS NOT NULL;

REVOKE UPDATE, DELETE, TRUNCATE ON source_product_snapshot FROM arilla_app;
