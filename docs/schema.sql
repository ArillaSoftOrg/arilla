-- Creator-Led AI Shopping Platform — çekirdek şema
-- PostgreSQL 16 + pgvector
--
-- Tasarım prensipleri:
--   1. product (kanonik ürün) ile offer (merchant listesi) ayrıdır.
--   2. offer.product_id NULLABLE'dır. Eşleşmemiş offer sistemde yaşayabilir.
--   3. price_point sadece INSERT alır. Geriye dönük üretilemeyen tek varlık budur.
--   4. embedding satırları model_version taşır. Model değişimi katalogu çöpe atmaz.
--   5. Para kuruş cinsinden BIGINT. Asla float.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
-- 0081: sorgu istatistikleri ayri semada; uygulama rolu erisemez. Rapor: pnpm db:health.
CREATE SCHEMA IF NOT EXISTS monitoring;
CREATE EXTENSION IF NOT EXISTS pg_stat_statements WITH SCHEMA monitoring;

-- ---------------------------------------------------------------------------
-- KATALOG
-- ---------------------------------------------------------------------------

CREATE TABLE merchant (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug            TEXT        NOT NULL UNIQUE,
    name            TEXT        NOT NULL,
    domain          TEXT        NOT NULL UNIQUE,
    logo_url        TEXT,
    -- veri erişimi
    source_type     TEXT        NOT NULL
                    CHECK (source_type IN ('xml_feed','api','affiliate_network','user_discovered','shopify')),
    feed_url        TEXT,
    feed_config     JSONB       NOT NULL DEFAULT '{}'::jsonb,
    refresh_minutes INTEGER     NOT NULL DEFAULT 360,
    -- ticari
    affiliate_network   TEXT,
    affiliate_status    TEXT    NOT NULL DEFAULT 'none'
                        CHECK (affiliate_status IN ('none','pending','active','suspended')),
    commission_rate_bp  INTEGER,          -- baz puan. 400 = %4
    deeplink_template   TEXT,
    -- durum
    is_active       BOOLEAN     NOT NULL DEFAULT TRUE,
    trust_score     SMALLINT    NOT NULL DEFAULT 50 CHECK (trust_score BETWEEN 0 AND 100),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE brand (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug        TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    name_norm   TEXT NOT NULL,            -- küçük harf, aksansız, boşluksuz
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX brand_name_norm_idx ON brand (name_norm);

-- 0089 (karar 0133): merkezi, magazadan bagimsiz agac (0016 kokleri + ~135 Turkce alt dal).
-- Magaza kategorisi buraya category_source_map ile baglanir; ikinci agac yoktur.
CREATE TABLE category (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug        TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    parent_id   BIGINT REFERENCES category(id),
    path        TEXT NOT NULL,            -- 'moda/canta/omuz-cantasi'
    -- Keşfet akışına girebilir mi. İç giyim, sağlık, mahrem ürünler FALSE.
    -- İsimsiz gösterim tek başına yeterli koruma değildir.
    is_discoverable BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX category_path_idx ON category (path text_pattern_ops);

-- Kanonik ürün. Birden fazla merchant'ın aynı ürünü buraya bağlanır.
CREATE TABLE product (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    public_id       UUID        NOT NULL DEFAULT uuid_generate_v4() UNIQUE,
    slug            TEXT        NOT NULL UNIQUE,
    title           TEXT        NOT NULL,
    brand_id        BIGINT      REFERENCES brand(id),
    category_id     BIGINT      REFERENCES category(id),
    gtin            TEXT,                 -- barkod. Türkiye'de sıklıkla boş.
    mpn             TEXT,
    -- Aynı modelin farklı renkleri aynı model_key'i paylaşır.
    -- product renk düzeyinde kanoniktir: siyah ve bej ayrı üründür.
    model_key       TEXT,
    color           TEXT,
    attributes      JSONB       NOT NULL DEFAULT '{}'::jsonb,  -- renk, malzeme, beden
    primary_image_url TEXT,
    -- denormalize edilmiş; teklifi yazan işlemde yenilenir, günlük cron ve
    -- `similarity --prices` onarır (karar 0072). İstek yolu bunları okur.
    -- Yalnızca AKTİF mağazanın fiyatlı aktif teklifi sayılır (arama ile aynı).
    -- min_price: aktif tekliflerin en düşüğü, TÜM varyantlar dahil (0033).
    -- "Başlangıç fiyatı"dır; farklı boyutlar (60/100 ml) karşılaştırılabilir
    -- "en ucuz" fiyat değildir. Varyant bazlı karşılaştırma ürün sayfasında.
    min_price       BIGINT,
    max_price       BIGINT,
    offer_count     INTEGER     NOT NULL DEFAULT 0,   -- farklı mağaza sayısı ("N mağaza")
    in_stock_count  INTEGER     NOT NULL DEFAULT 0,   -- stokta olan mağaza sayısı
    -- 0076 (karar 0127): yalnızca TRY dışı teklifi olan farklı mağaza sayısı. Fiyat
    -- özeti (min/max/offer_count/in_stock_count) TRY-only kalır; USD tutar kuruş değildir.
    foreign_offer_count INTEGER NOT NULL DEFAULT 0 CHECK (foreign_offer_count >= 0),
    price_updated_at TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- 0074 (karar 0121): aktarim ile kullaniciya yayin ayridir. Mevcut urunler 'published'.
    publication_state TEXT      NOT NULL DEFAULT 'published'
                    CHECK (publication_state IN ('draft', 'ready', 'held', 'published')),
    hold_reason     TEXT        CHECK (hold_reason IS NULL OR hold_reason ~ '^[a-z0-9_]{2,60}$'),
    published_at    TIMESTAMPTZ,
    -- Kaynak ilan kimligi: ayni kaynak ilani icin ikinci urun olusamaz.
    source_merchant_id BIGINT   REFERENCES merchant(id),
    source_external_id TEXT     CHECK (source_external_id IS NULL OR char_length(source_external_id) BETWEEN 1 AND 200),
    source_offer_id BIGINT      REFERENCES offer(id),
    CONSTRAINT product_source_pair CHECK ((source_merchant_id IS NULL) = (source_external_id IS NULL)),
    CONSTRAINT product_source_offer_has_key CHECK (source_offer_id IS NULL OR source_merchant_id IS NOT NULL),
    CONSTRAINT product_hold_reason_matches_state CHECK ((publication_state = 'held') = (hold_reason IS NOT NULL)),
    CONSTRAINT product_unpublished_is_source_listing
        CHECK (publication_state = 'published' OR source_merchant_id IS NOT NULL)
);
-- Kaynak kimligi ONDE: yonetim aramasi yalniz kimlikle sorar (mağaza bilinmez).
CREATE UNIQUE INDEX product_source_key_uniq ON product (source_external_id, source_merchant_id)
    WHERE source_merchant_id IS NOT NULL;
CREATE UNIQUE INDEX product_source_offer_uniq ON product (source_offer_id)
    WHERE source_offer_id IS NOT NULL;
CREATE INDEX product_unpublished_idx ON product (publication_state, id)
    WHERE publication_state <> 'published';
-- 0085 (karar 0130): magaza basina durum/neden sayimi (yonetim hunisi, catalog_build status).
CREATE INDEX product_source_state_idx ON product (source_merchant_id, publication_state, hold_reason)
    WHERE source_merchant_id IS NOT NULL;
CREATE INDEX product_brand_idx    ON product (brand_id);
CREATE INDEX product_category_idx ON product (category_id);
CREATE INDEX product_gtin_idx     ON product (gtin) WHERE gtin IS NOT NULL;
CREATE INDEX product_title_trgm   ON product USING gin (title gin_trgm_ops)
    WHERE publication_state = 'published';
-- 0104 (karar 0169): tum-yayin `product_title_fold_trgm` (0019) kaldirildi; asagidaki iki
-- bolum indeksi birlikte ayni satirlari kapsar ve yayin yazimini bir GIN daha az yavaslatir.
-- 0083 (karar 0129): metin aramasinin aday bolumleri; TRY teklifli urunler yurt disi
-- ilan yigininda filtrelenmez. Ifade/yuklem `search/text-match.ts` ile ayni.
CREATE INDEX product_title_fold_try_trgm ON product
    USING gin (lower(translate(title, 'ıİIŞşÇçĞğÖöÜüÂâÎîÛû', 'iiissccggoouuaaiiuu')) gin_trgm_ops)
    WHERE publication_state = 'published' AND offer_count > 0;
CREATE INDEX product_title_fold_foreign_trgm ON product
    USING gin (lower(translate(title, 'ıİIŞşÇçĞğÖöÜüÂâÎîÛû', 'iiissccggoouuaaiiuu')) gin_trgm_ops)
    WHERE publication_state = 'published' AND offer_count = 0;
CREATE INDEX product_min_price_idx ON product (min_price) WHERE min_price IS NOT NULL;
CREATE INDEX product_model_key_idx ON product (model_key) WHERE model_key IS NOT NULL;

-- Slug değişirse eski adres 301 ile yönlendirilir. Hiçbir URL ölmez.
CREATE TABLE product_slug_history (
    slug        TEXT   PRIMARY KEY,
    product_id  BIGINT NOT NULL REFERENCES product(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Bir merchant'ın bir ürün listesi. product_id NULL olabilir: henüz eşleşmemiş.
CREATE TABLE offer (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    merchant_id     BIGINT      NOT NULL REFERENCES merchant(id),
    product_id      BIGINT      REFERENCES product(id),          -- NULLABLE. Kasıtlı.
    external_id     TEXT        NOT NULL,                        -- merchant'ın kendi ID'si
    url             TEXT        NOT NULL,
    title_raw       TEXT        NOT NULL,
    brand_raw       TEXT,
    category_raw    TEXT,
    image_url       TEXT,
    image_hash      TEXT,                                        -- tekrarlı görsel tespiti
    attributes_raw  JSONB       NOT NULL DEFAULT '{}'::jsonb,
    -- güncel durum. Geçmiş price_point'te.
    current_price   BIGINT,
    list_price      BIGINT,
    currency        CHAR(3)     NOT NULL DEFAULT 'TRY',
    in_stock        BOOLEAN     NOT NULL DEFAULT TRUE,
    shipping_days   SMALLINT,
    shipping_cost   BIGINT,                  -- en ucuz görünen her zaman en ucuz değil
    free_shipping_threshold BIGINT,
    -- veri edinme yolu. Katalog talebe göre büyür.
    discovery_source TEXT       NOT NULL DEFAULT 'feed'
                     CHECK (discovery_source IN ('feed','api','user_link')),
    -- yaşam döngüsü
    first_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    is_active       BOOLEAN     NOT NULL DEFAULT TRUE,
    -- 0065 (karar 0111): satici, besleme kaynagi, degisiklik tespiti, guvenli deaktivasyon.
    seller_id       BIGINT      REFERENCES seller(id),          -- NULL = merchant'in kendisi
    feed_source_id  BIGINT      REFERENCES feed_source(id),
    fingerprint     TEXT        CHECK (fingerprint IS NULL OR fingerprint ~ '^[0-9a-f]{64}$'),
    last_changed_at TIMESTAMPTZ,
    last_snapshot_id BIGINT     REFERENCES source_snapshot(id),
    deactivated_at  TIMESTAMPTZ,
    deactivation_reason TEXT    CHECK (deactivation_reason IS NULL OR deactivation_reason IN
                                ('missing_from_snapshot','source_removed','admin','expired')),
    -- 0066 (karar 0112): kaynagin affiliate takip baglantisi; kanonik url'den AYRI.
    affiliate_url   TEXT        CHECK (affiliate_url IS NULL OR (char_length(affiliate_url) <= 2048
                                AND affiliate_url ~ '^https://')),
    CONSTRAINT offer_merchant_external_uniq UNIQUE (merchant_id, external_id)
);
CREATE INDEX offer_product_idx    ON offer (product_id) WHERE product_id IS NOT NULL;

-- 0086/0090: urun fiyat ozetinin TEK kaynagi (karar 0127 anlami). Kural salt okunur
-- `product_aggregate_values`te (0090); `refresh_product_aggregates` (TS ve Python) ve toplu
-- yayinin tek UPDATE'i (karar 0135) ayni degerleri okur.
-- 0178 (karar 0410): secilen teklif kurali; ozet, arama ve urun sayfasi bu iki fonksiyonu okur.
CREATE OR REPLACE FUNCTION offer_stock_tier(in_stock boolean, stock_state text)
RETURNS smallint
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
    -- 0 stokta, 1 stogu bilinmiyor (bildirilen `unknown` in_stock'tan once gelir, 0130), 2 tukenmis.
    SELECT (CASE WHEN stock_state = 'unknown' THEN 1 WHEN in_stock THEN 0 ELSE 2 END)::smallint
$$;

CREATE OR REPLACE FUNCTION offer_total(price bigint, shipping_cost bigint, free_shipping_threshold bigint)
RETURNS bigint
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
    SELECT price + CASE WHEN free_shipping_threshold IS NOT NULL AND price >= free_shipping_threshold
                        THEN 0 ELSE COALESCE(shipping_cost, 0) END
$$;

REVOKE ALL ON FUNCTION offer_stock_tier(boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION offer_stock_tier(boolean, text) TO arilla_app;
REVOKE ALL ON FUNCTION offer_total(bigint, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION offer_total(bigint, bigint, bigint) TO arilla_app;

CREATE OR REPLACE FUNCTION product_aggregate_values(product_ids bigint[])
RETURNS TABLE (
    product_id          bigint,
    min_price           bigint,
    max_price           bigint,
    offer_count         integer,
    in_stock_count      integer,
    foreign_offer_count integer
)
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
    SELECT p2.id,
           -- Ad `min_price` kalir (geriye uyumluluk); deger secilen teklifin fiyatidir.
           (array_agg(o.current_price ORDER BY
                offer_stock_tier(o.in_stock, o.attributes_raw->>'stock_state'),
                offer_total(o.current_price, o.shipping_cost, o.free_shipping_threshold),
                m.trust_score DESC, o.id
            ) FILTER (WHERE o.currency = 'TRY'))[1],
           max(o.current_price) FILTER (WHERE o.currency = 'TRY'),
           count(DISTINCT o.merchant_id) FILTER (WHERE o.currency = 'TRY')::int,
           count(DISTINCT o.merchant_id) FILTER (WHERE o.currency = 'TRY' AND o.in_stock)::int,
           count(DISTINCT o.merchant_id) FILTER (WHERE o.currency <> 'TRY')::int
      FROM product p2
      LEFT JOIN (offer o JOIN merchant m ON m.id = o.merchant_id AND m.is_active)
        ON o.product_id = p2.id AND o.is_active AND o.current_price IS NOT NULL
     WHERE p2.id = ANY(product_ids)
     GROUP BY p2.id
$$;
REVOKE ALL ON FUNCTION product_aggregate_values(bigint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION product_aggregate_values(bigint[]) TO arilla_app;

CREATE OR REPLACE FUNCTION refresh_product_aggregates(product_ids bigint[]) RETURNS integer
LANGUAGE sql
SET search_path = public, pg_temp
AS $$
    WITH target AS (
        SELECT p.id, agg.*
          FROM product p JOIN product_aggregate_values(product_ids) agg ON agg.product_id = p.id
         WHERE (p.min_price, p.max_price, p.offer_count, p.in_stock_count, p.foreign_offer_count)
               IS DISTINCT FROM (agg.min_price, agg.max_price, agg.offer_count,
                                 agg.in_stock_count, agg.foreign_offer_count)
         ORDER BY p.id
           FOR UPDATE OF p
    ), changed AS (
        UPDATE product p SET
            min_price           = t.min_price,
            max_price           = t.max_price,
            offer_count         = t.offer_count,
            in_stock_count      = t.in_stock_count,
            foreign_offer_count = t.foreign_offer_count,
            price_updated_at    = now(),
            updated_at          = now()
          FROM target t
         WHERE p.id = t.id
        RETURNING 1
    )
    SELECT count(*)::int FROM changed
$$;

REVOKE ALL ON FUNCTION refresh_product_aggregates(bigint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION refresh_product_aggregates(bigint[]) TO arilla_app;

CREATE INDEX offer_unmatched_idx  ON offer (merchant_id) WHERE product_id IS NULL;
-- 0071: magaza basina sayimlar icin indeks-yalniz tarama
CREATE INDEX offer_merchant_state_idx ON offer (merchant_id, is_active, product_id);
-- 0072: kalite denetimleri (adaysiz teklif siralamasi, bayatlik icin kapsayan indeks)
CREATE INDEX offer_unmatched_first_seen_idx ON offer (first_seen_at, id) WHERE product_id IS NULL AND is_active;
CREATE INDEX offer_active_seen_idx ON offer (id) INCLUDE (merchant_id, last_seen_at) WHERE is_active;
CREATE INDEX offer_image_hash_idx ON offer (image_hash) WHERE image_hash IS NOT NULL;
-- 0111 (karar 0185): offer_active_price_idx kaldirildi (0 tarama; fiyat degisimini HOT'tan aliyordu).
-- 0112 (karar 0185): fiyat/stok guncellemesi HOT olabilsin diye sayfada bos yer.
ALTER TABLE offer SET (fillfactor = 80);
CREATE INDEX offer_seller_idx ON offer (seller_id) WHERE seller_id IS NOT NULL;
CREATE INDEX offer_feed_source_idx ON offer (feed_source_id) WHERE feed_source_id IS NOT NULL;
-- 0067/0069: eslesmemis teklif sayfasi (/teklifler); 0069 trigram yerine tam metin.
CREATE INDEX offer_unmatched_recent_idx ON offer (last_seen_at DESC, id DESC)
    WHERE product_id IS NULL AND is_active;
CREATE INDEX offer_unmatched_title_fts ON offer USING gin (to_tsvector('simple', title_raw))
    WHERE product_id IS NULL AND is_active;

-- Offer görselleri (0053, karar 0073). Kaynak en fazla 6 görsel; kullanıcıya en
-- fazla 3'ü gösterilir (display_rank). Görsel ilk olarak offer'dan gelir; ürün
-- galerisi okuma sırasında en uygun offer'ın görsellerinden kurulur. Binary
-- YOK: URL + özet + metadata. r2_url ileride ayrı aynalama işi doldurur.
CREATE TABLE offer_image (
    id                  BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    offer_id            BIGINT      NOT NULL REFERENCES offer(id) ON DELETE CASCADE,
    url_hash            BYTEA       NOT NULL CHECK (octet_length(url_hash) = 16),  -- md5(normalize URL)
    source_url          TEXT        NOT NULL CHECK (char_length(source_url) BETWEEN 1 AND 2048),
    r2_url              TEXT        CHECK (r2_url IS NULL OR char_length(r2_url) BETWEEN 1 AND 2048),
    source_position     SMALLINT    NOT NULL CHECK (source_position >= 0),  -- mağaza sırası
    display_rank        SMALLINT    CHECK (display_rank IS NULL OR display_rank >= 0),  -- NULL: gösterilmez
    is_variant_specific BOOLEAN     NOT NULL DEFAULT FALSE,  -- kaynak görseli varyanta bağlamış mı
    image_hash          TEXT,
    perceptual_hash     BIGINT,
    width               INTEGER     CHECK (width IS NULL OR width > 0),
    height              INTEGER     CHECK (height IS NULL OR height > 0),
    status              TEXT        NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active', 'removed', 'broken')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT offer_image_url_uniq UNIQUE (offer_id, url_hash),
    CONSTRAINT offer_image_rank_uniq UNIQUE (offer_id, display_rank) DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT offer_image_rank_active CHECK (display_rank IS NULL OR status = 'active')
);

-- Beden varyantları. Stok bedene göre değişir; "senin bedenin var mı" sorusu
-- moda kategorisinde satın alma kararının kendisidir.
-- Fiyat geçmişi burada DEĞİL, offer düzeyinde tutulur.
CREATE TABLE offer_variant (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    offer_id       BIGINT  NOT NULL REFERENCES offer(id) ON DELETE CASCADE,
    external_id    TEXT    NOT NULL,
    size_label     TEXT,                    -- '38', 'M', 'Tek ebat'
    size_norm      TEXT,                    -- normalize edilmiş karşılaştırma anahtarı
    in_stock       BOOLEAN NOT NULL DEFAULT TRUE,
    price_override BIGINT,                  -- nadir. NULL ise offer.current_price geçerli.
    sku            TEXT,                    -- merchant'ın kendi SKU'su, varsa
    last_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- 0022 (docs/decisions/0036): bu ticari varyantın barkodu. Yalnızca GS1
    -- kontrol basamağı doğru değer; kaynak 'feed' | 'products_js' | 'sku'.
    gtin           TEXT,
    gtin_source    TEXT,
    -- 0065: saticilar arasi ortak ticari varyant + normalize eksenler.
    canonical_variant_id BIGINT REFERENCES canonical_variant(id),
    option_values  JSONB   NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(option_values) = 'object'),
    CONSTRAINT offer_variant_uniq UNIQUE (offer_id, external_id)
);
CREATE INDEX offer_variant_offer_idx ON offer_variant (offer_id) WHERE in_stock;
CREATE INDEX offer_variant_gtin_idx  ON offer_variant (gtin) WHERE gtin IS NOT NULL;
CREATE INDEX offer_variant_canonical_idx ON offer_variant (canonical_variant_id)
    WHERE canonical_variant_id IS NOT NULL;

-- Stok DEĞİŞİMİ olayları. Anlık görüntü değil — sadece durum değiştiğinde satır
-- yazılır, yoksa tablo her toplama koşusunda şişer.
-- "38 beden 3 gündür yok" ve "yeniden stoğa girdi" bildirimleri buradan gelir.
CREATE TABLE variant_stock_event (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    variant_id  BIGINT      NOT NULL REFERENCES offer_variant(id) ON DELETE CASCADE,
    in_stock    BOOLEAN     NOT NULL,
    observed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX variant_stock_event_idx ON variant_stock_event (variant_id, observed_at DESC);

-- Varyant FİYAT değişimi olayları (0026, docs/decisions/0037). price_point
-- teklif düzeyindedir (en ucuz varyant); çok boyutlu teklifte boyut bazlı
-- geçmiş buradan kurulur. Yalnızca değişimde + ilk görülmede yazılır.
-- APPEND-ONLY: arilla_app yalnızca SELECT + INSERT.
CREATE TABLE variant_price_event (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    variant_id  BIGINT      NOT NULL REFERENCES offer_variant(id) ON DELETE CASCADE,
    price       BIGINT      NOT NULL,          -- etkin fiyat: price_override ya da teklif fiyatı
    observed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX variant_price_event_idx ON variant_price_event (variant_id, observed_at DESC);

-- ---------------------------------------------------------------------------
-- FİYAT GEÇMİŞİ — sadece INSERT. Rakibin geriye dönük üretemeyeceği varlık.
-- Aya göre partition. İlk günden toplanmaya başlanmalı.
-- ---------------------------------------------------------------------------

CREATE TABLE price_point (
    offer_id    BIGINT      NOT NULL REFERENCES offer(id),
    observed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    price       BIGINT      NOT NULL,
    list_price  BIGINT,
    in_stock    BOOLEAN     NOT NULL,
    PRIMARY KEY (offer_id, observed_at)
) PARTITION BY RANGE (observed_at);

-- Partition'lar aylık olarak önceden oluşturulur (cron veya pg_partman).
CREATE TABLE price_point_2026_09 PARTITION OF price_point
    FOR VALUES FROM ('2026-09-01') TO ('2026-10-01');
CREATE TABLE price_point_2026_10 PARTITION OF price_point
    FOR VALUES FROM ('2026-10-01') TO ('2026-11-01');

-- Güvenlik ağı. NORMAL DURUM: boş. Dolu ise aylık partition üretimi
-- çalışmamış demektir; kritik uyarı üretir. Runbook: docs/ops.md.
CREATE TABLE price_point_default PARTITION OF price_point DEFAULT;

-- 0077: price_point_offer_time_idx kaldirildi (PK ile ayni; geriye taranir).

-- Gece toplu işiyle doldurulur. İstek yolu fiyat geçmişini taramaz, burayı okur.
-- "Şu an iyi fiyat mı?" ve sahte indirim tespiti bu tablodan cevaplanır.
CREATE TABLE product_price_stats (
    product_id       BIGINT      PRIMARY KEY REFERENCES product(id),
    min_30d          BIGINT,
    min_90d          BIGINT,
    max_90d          BIGINT,
    median_90d       BIGINT,
    current_percentile SMALLINT,             -- 0 = son 90 günün en düşüğü
    drop_count_90d   SMALLINT,               -- kaç kez düştü
    last_drop_at     TIMESTAMPTZ,
    -- sahte indirim sinyali: liste fiyatı indirimden hemen önce yükseltilmiş mi
    list_price_inflated BOOLEAN  NOT NULL DEFAULT FALSE,
    list_price_raised_at TIMESTAMPTZ,
    computed_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- ANLAM KATMANI
-- ---------------------------------------------------------------------------

-- Embedding offer üzerinden üretilir (her merchant'ın kendi fotoğrafı var),
-- benzerlik product üzerinden hesaplanır.
--
-- DİKKAT: `target_id` POLİMORFİKTİR — `target_type`'a göre offer, product ya
-- da query gösterir. Bir kolon üç tabloya birden referans veremeyeceği için
-- burada FOREIGN KEY YOKTUR; yani `CASCADE` bu tabloya değmez ve Postgres
-- referans bütünlüğünü kendiliğinden sağlamaz. Silme yönü migration `0014`
-- içindeki trigger'lara, yazma yönü `pnpm db:orphans` izlemesine bağlıdır.
-- Gerekçe ve bulunan arıza: `docs/decisions/0020-polimorfik-butunluk.md`.
CREATE TABLE embedding (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    target_type   TEXT        NOT NULL CHECK (target_type IN ('offer','product','query')),
    target_id     BIGINT      NOT NULL,
    kind          TEXT        NOT NULL CHECK (kind IN ('image','text')),
    model_version TEXT        NOT NULL,          -- 'siglip-so400m-v1' gibi
    vector        vector(768) NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT embedding_uniq UNIQUE (target_type, target_id, kind, model_version)
);
CREATE INDEX embedding_ann_idx ON embedding
    USING hnsw (vector vector_cosine_ops)
    WHERE target_type = 'offer';
-- 0077: embedding_target_idx kaldirildi (embedding_uniq on eki).

-- 0105 (karar 0177): urun duzeyinde metin vektoru, `embedding`ten AYRI tablo. halfvec (yarim
-- duyarlik): 12 M urunde float32 diske sigmaz. Gercek FK, urun silinince vektor de gider.
-- content_hash = sha256(model, text_version, kanonik metin)[:16]: ayni metin ayni vektor (API'siz kopya).
-- source_hash  = md5(title || U+001F || brand.name): degisen urun SQL'de bulunur.
-- HNSW yukleme bittikten sonra ayri `kind: concurrent` migration ile kurulur.
-- Benzerlik urun kimligi kaniti DEGILDIR; eslestirme resolve + vetolardadir.
CREATE TABLE product_text_embedding (
    product_id    BIGINT       NOT NULL REFERENCES product(id) ON DELETE CASCADE,
    model_version TEXT         NOT NULL CHECK (model_version ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
    text_version  SMALLINT     NOT NULL CHECK (text_version > 0),
    content_hash  BYTEA        NOT NULL CHECK (octet_length(content_hash) = 16),
    source_hash   BYTEA        NOT NULL CHECK (octet_length(source_hash) = 16),
    embedding     halfvec(768) NOT NULL,
    embedded_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (product_id, model_version)
);
CREATE INDEX product_text_embedding_hash_idx
    ON product_text_embedding (model_version, content_hash);

-- 0110 (karar 0181): embedding indeks yasam dongusu. Model/boyut/aile Python kayit defterinde
-- (services/ingest/enrich/model_registry.json); burada yalniz durum. Hedef basina tek `active`
-- (kismi unique). Gecis/rollback tek islemde: `python -m enrich.index`. Satir silinmez.
CREATE TABLE embedding_index (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    target        TEXT        NOT NULL CHECK (target IN ('product_text')),
    model_version TEXT        NOT NULL CHECK (model_version ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
    index_family  TEXT        NOT NULL CHECK (index_family ~ '^[a-z][a-z0-9_]{1,63}$'),
    dimensions    INTEGER     NOT NULL CHECK (dimensions BETWEEN 1 AND 4000),
    storage_table TEXT        NOT NULL
                  CHECK (storage_table IN ('product_text_embedding', 'product_text_embedding_d384',
                                           'product_text_embedding_d1024')),
    state         TEXT        NOT NULL DEFAULT 'building'
                  CHECK (state IN ('building', 'shadow', 'active', 'retired')),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    activated_at  TIMESTAMPTZ,
    retired_at    TIMESTAMPTZ,
    CONSTRAINT embedding_index_target_model UNIQUE (target, model_version),
    CONSTRAINT embedding_index_table_dims CHECK (
        (storage_table = 'product_text_embedding' AND dimensions = 768)
        OR (storage_table = 'product_text_embedding_d384' AND dimensions = 384)
        OR (storage_table = 'product_text_embedding_d1024' AND dimensions = 1024)
    ),
    CONSTRAINT embedding_index_active_stamped CHECK (state <> 'active' OR activated_at IS NOT NULL),
    CONSTRAINT embedding_index_retired_stamped CHECK (state <> 'retired' OR retired_at IS NOT NULL)
);
CREATE UNIQUE INDEX embedding_index_one_active ON embedding_index (target) WHERE state = 'active';
-- arilla_app: DELETE/TRUNCATE yok. Tohum: ('product_text', 'jina-embeddings-v3', active).

-- 0110 (karar 0181): 384 boyutlu modellerin urun metin vektoru; sozlesme product_text_embedding ile ayni.
CREATE TABLE product_text_embedding_d384 (
    product_id    BIGINT       NOT NULL REFERENCES product(id) ON DELETE CASCADE,
    model_version TEXT         NOT NULL CHECK (model_version ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
    text_version  SMALLINT     NOT NULL CHECK (text_version > 0),
    content_hash  BYTEA        NOT NULL CHECK (octet_length(content_hash) = 16),
    source_hash   BYTEA        NOT NULL CHECK (octet_length(source_hash) = 16),
    embedding     halfvec(384) NOT NULL,
    embedded_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (product_id, model_version)
);
CREATE INDEX product_text_embedding_d384_hash_idx
    ON product_text_embedding_d384 (model_version, content_hash);

-- 0114 (karar 0195): 1024 boyutlu modellerin (BGE-M3) urun metin vektoru; sozlesme ayni, embedding
-- STORAGE PLAIN (satir icinde). HNSW yukleme sonrasi ayri `concurrent` migration'da.
CREATE TABLE product_text_embedding_d1024 (
    product_id    BIGINT        NOT NULL REFERENCES product(id) ON DELETE CASCADE,
    model_version TEXT          NOT NULL CHECK (model_version ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
    text_version  SMALLINT      NOT NULL CHECK (text_version > 0),
    content_hash  BYTEA         NOT NULL CHECK (octet_length(content_hash) = 16),
    source_hash   BYTEA         NOT NULL CHECK (octet_length(source_hash) = 16),
    embedding     halfvec(1024) NOT NULL,
    embedded_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
    PRIMARY KEY (product_id, model_version)
);
ALTER TABLE product_text_embedding_d1024 ALTER COLUMN embedding SET STORAGE PLAIN;
CREATE INDEX product_text_embedding_d1024_hash_idx
    ON product_text_embedding_d1024 (model_version, content_hash);
-- 0115 (karar 0195/0196): BGE-M3 kismi HNSW; vektorler yuklendikten SONRA, `kind: concurrent`.
CREATE INDEX product_text_embedding_d1024_hnsw_bge_m3_5617a9f6_v1
    ON product_text_embedding_d1024 USING hnsw (embedding halfvec_cosine_ops)
    WITH (m = 16, ef_construction = 200)
    WHERE model_version = 'bge-m3-5617a9f6';

-- 0108 (karar 0178): anlamsal arama golge olcumu. Kullaniciya donen sonuc degismez; yalniz
-- sayisal olculer (sorgu metni/ozeti, kullanici/oturum, urun kimligi YOK). Saklama 90 gun.
CREATE TABLE semantic_shadow_event (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    outcome          TEXT        NOT NULL
                     CHECK (outcome IN ('measured', 'no_vector', 'ineligible', 'capped', 'error')),
    reason           TEXT        CHECK (reason IS NULL OR reason ~ '^[a-z][a-z0-9_]{1,39}$'),
    model_version    TEXT        NOT NULL CHECK (model_version ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
    text_count       INTEGER     NOT NULL CHECK (text_count >= 0),
    text_with_vector INTEGER     NOT NULL DEFAULT 0 CHECK (text_with_vector >= 0),
    candidate_count  INTEGER     NOT NULL DEFAULT 0 CHECK (candidate_count >= 0),
    best_similarity  REAL        CHECK (best_similarity IS NULL OR best_similarity BETWEEN -1 AND 1),
    gate_passed      INTEGER     NOT NULL DEFAULT 0 CHECK (gate_passed >= 0),
    semantic_only    INTEGER     NOT NULL DEFAULT 0 CHECK (semantic_only >= 0),
    top_n            SMALLINT    NOT NULL CHECK (top_n BETWEEN 1 AND 10),
    overlap_top_n    SMALLINT    NOT NULL DEFAULT 0 CHECK (overlap_top_n BETWEEN 0 AND 10),
    new_in_top_n     SMALLINT    NOT NULL DEFAULT 0 CHECK (new_in_top_n BETWEEN 0 AND 10),
    embed_ms         INTEGER     CHECK (embed_ms IS NULL OR embed_ms >= 0),
    knn_ms           INTEGER     CHECK (knn_ms IS NULL OR knn_ms >= 0),
    cache_hit        BOOLEAN
);
CREATE INDEX semantic_shadow_event_created_idx ON semantic_shadow_event (created_at);

-- 0109 (karar 0179): kalici (kanonik metin, vektor) arsivi. Urune FK YOK: urun silinse/degisse de
-- kalir. Yalniz ekleme (arilla_app UPDATE/DELETE/TRUNCATE yapamaz). Ayni metin tek satir.
-- Kullanici sorgu metni yazilmaz (KVKK). Ileride kendi modelimizi egitmek/damitmak icin.
CREATE TABLE embedding_dataset (
    model_version    TEXT         NOT NULL CHECK (model_version ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
    content_hash     BYTEA        NOT NULL CHECK (octet_length(content_hash) = 16),
    text_version     SMALLINT     NOT NULL CHECK (text_version > 0),
    task             TEXT         NOT NULL CHECK (task ~ '^[a-z][a-z._]{1,39}$'),
    input_text       TEXT         NOT NULL CHECK (char_length(input_text) BETWEEN 1 AND 2000),
    embedding        halfvec(768) NOT NULL,
    source           TEXT         NOT NULL CHECK (source IN ('api', 'backfill')),
    first_product_id BIGINT,
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (model_version, content_hash)
);

-- Eşleştirme kuyruğu. Eşiğin üstü otomatik kabul, altı insan onayına düşer.
CREATE TABLE match_candidate (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    offer_id     BIGINT      NOT NULL REFERENCES offer(id),
    product_id   BIGINT      NOT NULL REFERENCES product(id),
    score        REAL        NOT NULL,
    method       TEXT        NOT NULL
                 CHECK (method IN ('gtin','mpn','text','image','hybrid')),
    status       TEXT        NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','auto_accepted','accepted','rejected')),
    reviewed_by  BIGINT      REFERENCES app_user(id) ON DELETE SET NULL, -- 0028 FK, 0039 SET NULL
    reviewed_at  TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- 0028 (docs/decisions/0041): red nedeni; NULL = belirtilmedi.
    -- 'superseded' = ayni teklifin baska adayi onaylandi.
    review_reason TEXT
                 CHECK (review_reason IN ('not_same_product','different_color','different_size',
                                          'bad_data','other','superseded')),
    -- 0028: resolver'in skor aciklamasi (yontem, metin benzerligi, inceleme
    -- nedeni, otomatik kabul uygunlugu). Eski satirlarda NULL.
    explain      JSONB,
    CONSTRAINT match_candidate_uniq UNIQUE (offer_id, product_id)
);
CREATE INDEX match_candidate_pending_idx ON match_candidate (score DESC)
    WHERE status = 'pending';

-- Önceden hesaplanmış alternatifler. İstek yolu SADECE burayı okur.
CREATE TABLE similarity_edge (
    product_a   BIGINT NOT NULL REFERENCES product(id),
    product_b   BIGINT NOT NULL REFERENCES product(id),
    kind        TEXT   NOT NULL
                CHECK (kind IN ('same','visual','semantic','substitute')),
    score       REAL   NOT NULL,
    computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (product_a, product_b, kind),
    CONSTRAINT similarity_no_self CHECK (product_a <> product_b)
);
CREATE INDEX similarity_lookup_idx ON similarity_edge (product_a, kind, score DESC);

-- Üretilmiş ve saklanan AI çıktıları. Bir kez üretilir, bin kez okunur.
--
-- `embedding` ile aynı polimorfik kısıt geçerlidir: `target_id` bir foreign
-- key değildir, bütünlük `0014` trigger'ları + `pnpm db:orphans` iledir.
-- Ek olarak `target_type` burada SERBEST TEXT'tir (`embedding`'in aksine
-- CHECK yok), o yüzden yetim izlemesi tanınmayan türü de sayar.
CREATE TABLE generated_content (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    target_type   TEXT        NOT NULL,
    target_id     BIGINT      NOT NULL,
    kind          TEXT        NOT NULL
                  -- review_summary MVP'de yok, yorum özelliği ertelendi
                  CHECK (kind IN ('attribute_extract','description','comparison')),
    model_version TEXT        NOT NULL,
    content       JSONB       NOT NULL,
    input_hash    TEXT        NOT NULL,   -- girdi değişmediyse yeniden üretme
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT generated_content_uniq UNIQUE (target_type, target_id, kind, model_version)
);

-- ---------------------------------------------------------------------------
-- GÖRSEL ARAMA VE LİNK ÖNEKİ — kullanıcı tetikli keşif (D4)
-- routes.md: kök catch-all ve /ara/gorsel. İkisi de "bilinmeyen ürün akışı
-- ilk günden çalışmalıdır" kuralının somutlaşmış hali.
-- ---------------------------------------------------------------------------

-- Yüklenen görselin izi. CLAUDE.md kural 1'in tek istisnası burada geçer:
-- istek yolundaki tek model çağrısı, `EmbeddingService` arkasından ve
-- `image_hash` ile cache'lenerek yapılır (architecture.md §2). KVKK
-- (docs/kvkk.md): ham dosya en fazla 30 gün obje deposunda kalır,
-- `purge_after` geçince silinir ve `object_key` NULL'a çekilir — embedding
-- ve hash kalıcı kalabilir, ham dosya kalmaz.
CREATE TABLE image_upload (
    id               BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id          BIGINT      REFERENCES app_user(id),   -- anonim olabilir
    session_id       TEXT        NOT NULL,
    image_hash       TEXT        NOT NULL,                  -- sha256, embedding cache anahtarı
    object_key       TEXT,                                  -- purge sonrası NULL
    has_face         BOOLEAN     NOT NULL DEFAULT FALSE,
    status           TEXT        NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending','embedded','rejected_not_product','rejected_moderation')),
    rejection_reason TEXT,
    embedding_id     BIGINT      REFERENCES embedding(id),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    purge_after      TIMESTAMPTZ NOT NULL DEFAULT now() + INTERVAL '30 days'
);
-- Ayni gorsel iki kez islenmiyor: embed edilmis bir hash bulunursa yeniden
-- API'ye gidilmez, api_usage.cache_hit=true yazilir.
CREATE INDEX image_upload_hash_idx    ON image_upload (image_hash) WHERE status = 'embedded';
CREATE INDEX image_upload_user_idx    ON image_upload (user_id, created_at DESC) WHERE user_id IS NOT NULL;
CREATE INDEX image_upload_session_idx ON image_upload (session_id, created_at DESC);
CREATE INDEX image_upload_purge_idx   ON image_upload (purge_after) WHERE object_key IS NOT NULL;

-- Kök catch-all'ın tekil link çözümleme durumu. `docs/decisions/0014`: tek
-- çözümleme `ingest_run` yazmaz (o toplu iş kaydıdır); bekleme ekranı bu
-- satırı poll'lar. Worker aynı `collect.link.resolver.resolve_url`'i Redis
-- kuyruğundan tetikler (services/ingest/collect/link/__main__.py).
-- `offer_id` doluyken `offer.product_id` henüz NULL olabilir — B4'ün
-- gecelik eşleştirmesi ayrı çalışır; bu satır yalnızca offer'ın yazıldığını
-- doğrular, ürün sayfasının varlığını değil.
CREATE TABLE link_resolution_request (
    id           UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    url_raw      TEXT        NOT NULL,
    session_id   TEXT        NOT NULL,
    user_id      BIGINT      REFERENCES app_user(id),
    status       TEXT        NOT NULL DEFAULT 'queued'
                 CHECK (status IN ('queued','processing','resolved','failed')),
    offer_id     BIGINT      REFERENCES offer(id),
    error_text   TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at  TIMESTAMPTZ,
    -- 0021 (docs/decisions/0035): link araması. `normalized_url` izleme
    -- parametresiz, fragment'sız kanonik adres — oturumlar arası önbellek
    -- anahtarı (aynı ürün linki TTL içinde yeniden getirilmez).
    normalized_url     TEXT,
    -- Worker'ın sayfadan okuduğu arama sinyalleri; YALNIZCA sayfada gerçekten
    -- bulunan alanlar yazılır (title, brand, category, gtin, mpn, sku,
    -- image_url, price+currency, extraction_layer, site, image_status).
    -- Fiyat yalnızca yapılandırılmış katmandan ve para birimiyle birlikte gelir.
    source             JSONB,
    -- Kullanıcıya gösterilecek durumun kararlı kodu; `error_text` ayrıntıdır.
    -- 'invalid_url','blocked_destination','robots_disallowed','access_denied',
    -- 'not_found','rate_limited','upstream_error','http_error','timeout',
    -- 'fetch_failed','too_many_redirects','unsupported_content','too_large',
    -- 'no_product','queue_unavailable','unexpected'
    error_code         TEXT,
    -- Kaynak görselin vektörü (offer'ın `image` embedding'i). NULL: görsel yok,
    -- işlenemedi ya da sağlayıcı yapılandırılmamış — arama metinle yürür.
    image_embedding_id BIGINT      REFERENCES embedding(id)
);
CREATE INDEX link_resolution_request_session_idx ON link_resolution_request (session_id, created_at DESC);
CREATE INDEX link_resolution_request_url_idx     ON link_resolution_request (normalized_url, created_at DESC)
    WHERE normalized_url IS NOT NULL;
-- 0029: /yonetim/arama/link en yeniden eskiye okur (created_at ile baslayan tek indeks).
CREATE INDEX link_resolution_request_created_idx ON link_resolution_request (created_at DESC, id DESC);

-- ---------------------------------------------------------------------------
-- KULLANICI VE CREATOR
-- ---------------------------------------------------------------------------

CREATE TABLE app_user (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    public_id     UUID        NOT NULL DEFAULT uuid_generate_v4() UNIQUE,
    email         TEXT        UNIQUE,               -- giriş e-posta bağlantısıyla; telefon/Apple girişinde NULL olabilir (0025)
    email_verified_at TIMESTAMPTZ,
    display_name  TEXT,
    avatar_url    TEXT,
    role          TEXT        NOT NULL DEFAULT 'user'
                  CHECK (role IN ('user','creator','moderator','admin')),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at  TIMESTAMPTZ,
    -- 0034 (0047): davet kodu, ilk istendiginde uretilir.
    referral_code TEXT CHECK (referral_code IS NULL OR referral_code ~ '^[A-HJ-NP-Z2-9]{8}$'),
    referral_public_code TEXT CHECK (referral_public_code IS NULL OR referral_public_code ~ '^[A-Z]{2}-[0-9]{5}$'),
    -- 0045 (0060): karsilama akisi tamamlandi/atlandi. NULL = henuz gosterilmedi; mevcut hesaplar created_at ile dolduruldu.
    onboarded_at  TIMESTAMPTZ
);
CREATE INDEX app_user_role_idx ON app_user (role) WHERE role <> 'user';
CREATE UNIQUE INDEX app_user_referral_code_unique ON app_user (referral_code) WHERE referral_code IS NOT NULL;
CREATE UNIQUE INDEX app_user_referral_public_code_unique ON app_user (referral_public_code) WHERE referral_public_code IS NOT NULL;

-- ---------------------------------------------------------------------------
-- KİMLİK DOĞRULAMA — e-posta bağlantısı ile giriş
-- Token asla düz metin saklanmaz, asla log'a yazılmaz.
-- ---------------------------------------------------------------------------

CREATE TABLE auth_token (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email       TEXT        NOT NULL,
    token_hash  TEXT        NOT NULL UNIQUE,   -- SHA-256, düz metin değil
    expires_at  TIMESTAMPTZ NOT NULL,          -- oluşturulma + 15 dakika
    consumed_at TIMESTAMPTZ,                   -- tek kullanımlık
    request_ip  INET,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX auth_token_email_idx ON auth_token (email, created_at DESC);
-- 0030: temizlik isi tuketilmis satirlari da siler (0077: eski kismi indeks kaldirildi).
CREATE INDEX auth_token_expires_idx ON auth_token (expires_at);

CREATE TABLE session (
    id            UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id       BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    token_hash    TEXT        NOT NULL UNIQUE,
    user_agent    TEXT,
    ip            INET,
    expires_at    TIMESTAMPTZ NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- 0036 (docs/decisions/0049): kaba istek baglami; yalnizca yeni oturumlarda.
    device_class   TEXT CHECK (device_class IS NULL OR device_class IN ('mobile','tablet','desktop','other')),
    browser_family TEXT CHECK (browser_family IS NULL OR browser_family IN
                               ('chrome','safari','firefox','edge','samsung','opera','other')),
    country_code   TEXT CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
    -- 0162 (karar 0361): yonetim konsolundaki son gercek etkilesim.
    admin_last_active_at TIMESTAMPTZ,
    -- 0165 (karar 0370): yalniz mobil devirle acilan oturumda dolu; NULL = `created_at`.
    authenticated_at TIMESTAMPTZ
);
CREATE INDEX session_user_idx ON session (user_id);
CREATE INDEX session_expiry_idx ON session (expires_at);

CREATE TABLE user_identity (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id          BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    provider         TEXT        NOT NULL CHECK (provider IN ('google', 'apple', 'phone')),  -- 0025: apple=sub, phone=E.164
    provider_subject TEXT        NOT NULL,
    email            TEXT,
    email_verified   BOOLEAN     NOT NULL DEFAULT FALSE,
    display_name     TEXT,
    avatar_url       TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT user_identity_provider_subject_unique UNIQUE (provider, provider_subject)
);
CREATE INDEX user_identity_user_idx ON user_identity (user_id);
CREATE INDEX user_identity_email_idx ON user_identity (email) WHERE email IS NOT NULL;

-- Telefonla giriş kodu (0025). Kod düz metin saklanmaz: HMAC(SESSION_SECRET,
-- telefon + kod). Tek kullanımlık, süreli, yanlış deneme sayılı.
CREATE TABLE phone_login_code (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    phone       TEXT        NOT NULL,          -- E.164
    code_hash   TEXT        NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    attempts    SMALLINT    NOT NULL DEFAULT 0,
    request_ip  INET,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX phone_login_code_phone_idx ON phone_login_code (phone, created_at DESC);
CREATE INDEX phone_login_code_expires_idx ON phone_login_code (expires_at);  -- 0030: temizlik isi

-- E-posta + sifre (0101, docs/decisions/0150). Sifre ozeti YALNIZCA e-posta
-- kontrolu kanitlandiktan sonra yazilir. Token duz metin saklanmaz (HMAC-SHA256).
CREATE TABLE password_credential (
    user_id       BIGINT      PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    password_hash TEXT        NOT NULL CHECK (password_hash LIKE '$argon2id$%'),  -- PHC dizgisi
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE email_credential_token (
    id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    purpose               TEXT        NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
    email                 TEXT        NOT NULL,
    token_hash            TEXT        NOT NULL UNIQUE,
    pending_password_hash TEXT,        -- yalnizca verify_email: kayitta secilen sifrenin ozeti
    pending_display_name  TEXT,
    expires_at            TIMESTAMPTZ NOT NULL,
    consumed_at           TIMESTAMPTZ,
    request_ip            INET,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT email_credential_token_pending_only_verify
        CHECK (purpose = 'verify_email' OR (pending_password_hash IS NULL AND pending_display_name IS NULL)),
    CONSTRAINT email_credential_token_verify_has_hash
        CHECK (purpose <> 'verify_email' OR pending_password_hash IS NOT NULL)
);
CREATE INDEX email_credential_token_email_idx   ON email_credential_token (email, purpose, created_at DESC);
CREATE INDEX email_credential_token_expires_idx ON email_credential_token (expires_at);

-- Erken erişim listesi (0031). Kullanıcı başına tek satır (PK = user_id):
-- her başarılı girişte idempotent oluşur (ON CONFLICT DO NOTHING). Ürün
-- kapısı bu tabloya değil `PRODUCT_ACCESS` bayrağına ve role bakar; satır
-- yalnızca "listeye katıldı" kaydıdır. Durum şimdilik yalnızca 'pending';
-- onay akışı gerekirse CHECK geriye uyumlu genişletilir.
CREATE TABLE early_access (
    user_id     BIGINT      PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    status      TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX early_access_created_idx ON early_access (created_at DESC);

-- Erken erisim sayaci (0050, karar 0065): platform disi (e-postayla gelen)
-- gercek basvurularin sayisi. Tek satir; gosterilen sayi = bu deger +
-- COUNT(early_access). Yonetici elle gunceller (denetim kaydi + gerekce);
-- otomatik/rastgele artis yok. Uygulama yalnizca SELECT/UPDATE yapar.
CREATE TABLE early_access_counter (
    id                 SMALLINT    PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    off_platform_count INTEGER     NOT NULL CHECK (off_platform_count BETWEEN 0 AND 1000000),
    updated_by         BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Kullanıcı geri bildirimi (0032, karar 0045) ve iletişim formu (0047, karar
-- 0061). `/geri-bildirim` ve `/iletisim` aynı tabloya `kind` ile ayrılarak
-- yazar; girişli kullanıcı da anonim ziyaretçi de, yalnızca sunucu üzerinden.
-- Uygulama `status` olarak yalnızca 'new' yazar; diğer değerler ileride
-- yönetim paneli içindir. Hesap silinince satır da silinir.
CREATE TABLE feedback (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     BIGINT      REFERENCES app_user(id) ON DELETE CASCADE,
    kind        TEXT        NOT NULL DEFAULT 'feedback' CHECK (kind IN ('feedback','contact')),
    -- İletişim formunda yanıt için ad; geri bildirimde NULL.
    name        TEXT        CHECK (name IS NULL OR char_length(btrim(name)) BETWEEN 1 AND 100),
    email       TEXT        CHECK (email IS NULL OR char_length(email) BETWEEN 3 AND 254),
    -- Kategori türe göre: geri bildirim ve iletişim listeleri ayrı.
    category    TEXT        NOT NULL,
    title       TEXT        NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
    message     TEXT        NOT NULL CHECK (char_length(btrim(message)) BETWEEN 1 AND 10000),
    priority    TEXT        CHECK (priority IN ('low','medium','high')),
    status      TEXT        NOT NULL DEFAULT 'new' CHECK (status IN
                    ('new','reviewing','planned','resolved','rejected')),
    source      TEXT        NOT NULL CHECK (source IN ('public','early_access')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT feedback_source_matches_user CHECK (
        (user_id IS NULL AND source = 'public') OR (user_id IS NOT NULL AND source = 'early_access')
    ),
    CONSTRAINT feedback_category_check CHECK (
        (kind = 'feedback' AND category IN
            ('suggestion','bug','feature_request','ux','product_store','other'))
        OR
        (kind = 'contact' AND category IN
            ('general','account','price_error','bug','partnership','privacy','other'))
    ),
    -- İletişim gönderisinde yanıt adresi ve ad zorunlu.
    CONSTRAINT feedback_contact_reply_address CHECK (
        kind <> 'contact' OR (email IS NOT NULL AND name IS NOT NULL)
    )
);
CREATE INDEX feedback_created_idx ON feedback (created_at DESC);
CREATE INDEX feedback_user_idx ON feedback (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX feedback_kind_created_idx ON feedback (kind, created_at DESC, id DESC);

-- 0043 (karar 0058): form / anket merkezi. Geri bildirimden ayrıdır.
CREATE TABLE form (
    id                        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug                      TEXT NOT NULL UNIQUE CHECK (char_length(slug) BETWEEN 3 AND 80 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    title                     TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
    description               TEXT CHECK (description IS NULL OR char_length(description) <= 2000),
    status                    TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','closed')),
    audience                  TEXT NOT NULL DEFAULT 'public' CHECK (audience IN ('public','authenticated','early_access')),
    kind                      TEXT NOT NULL DEFAULT 'survey' CHECK (kind IN ('survey','onboarding')),
    allow_skip                BOOLEAN NOT NULL DEFAULT false,
    allow_multiple_responses  BOOLEAN NOT NULL DEFAULT false,
    starts_at                 TIMESTAMPTZ,
    ends_at                   TIMESTAMPTZ,
    created_by                BIGINT REFERENCES app_user(id) ON DELETE SET NULL,
    updated_by                BIGINT REFERENCES app_user(id) ON DELETE SET NULL,
    published_at              TIMESTAMPTZ,
    closed_at                 TIMESTAMPTZ,
    created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT form_window_order CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at),
    CONSTRAINT form_onboarding_needs_user CHECK (kind <> 'onboarding' OR audience <> 'public')
);
-- Aynı anda en fazla bir yayında onboarding formu.
CREATE UNIQUE INDEX form_one_published_onboarding ON form (kind) WHERE kind = 'onboarding' AND status = 'published';

CREATE TABLE form_question (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    form_id      BIGINT NOT NULL REFERENCES form(id) ON DELETE CASCADE,
    label        TEXT NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 300),
    description  TEXT CHECK (description IS NULL OR char_length(description) <= 1000),
    type         TEXT NOT NULL CHECK (type IN ('single_choice','multiple_choice','short_text','long_text')),
    required     BOOLEAN NOT NULL DEFAULT false,
    sort_order   INTEGER NOT NULL CHECK (sort_order >= 0),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (form_id, sort_order)
);

CREATE TABLE form_question_option (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    question_id  BIGINT NOT NULL REFERENCES form_question(id) ON DELETE CASCADE,
    label        TEXT NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 200),
    sort_order   INTEGER NOT NULL CHECK (sort_order >= 0),
    UNIQUE (question_id, sort_order)
);

CREATE TABLE form_response (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    form_id          BIGINT NOT NULL REFERENCES form(id) ON DELETE CASCADE,
    user_id          BIGINT REFERENCES app_user(id) ON DELETE CASCADE,
    single_response  BOOLEAN NOT NULL,   -- yanıt anındaki NOT allow_multiple_responses
    source           TEXT CHECK (source IS NULL OR source IN ('link','onboarding','account')),
    submitted_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Tek yanıtlı formda girişli kullanıcı en fazla bir yanıt verir (motor zorlar).
CREATE UNIQUE INDEX form_response_single_user ON form_response (form_id, user_id) WHERE single_response AND user_id IS NOT NULL;

CREATE TABLE form_answer (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    response_id  BIGINT NOT NULL REFERENCES form_response(id) ON DELETE CASCADE,
    question_id  BIGINT NOT NULL REFERENCES form_question(id) ON DELETE CASCADE,
    option_id    BIGINT REFERENCES form_question_option(id) ON DELETE CASCADE,
    text_value   TEXT CHECK (text_value IS NULL OR char_length(text_value) BETWEEN 1 AND 5000),
    CONSTRAINT form_answer_one_value CHECK ((option_id IS NULL) <> (text_value IS NULL))
);

-- "Şimdilik geç": tamamlandı SAYILMAZ, yalnızca hatırlatma kaydı.
CREATE TABLE form_skip (
    form_id     BIGINT NOT NULL REFERENCES form(id) ON DELETE CASCADE,
    user_id     BIGINT NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    skipped_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (form_id, user_id)
);

CREATE TABLE creator (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id         BIGINT      NOT NULL UNIQUE REFERENCES app_user(id),
    handle          TEXT        NOT NULL UNIQUE,   -- /@elif
    display_name    TEXT        NOT NULL,
    bio             TEXT,
    avatar_url      TEXT,
    tier            TEXT        NOT NULL DEFAULT 'starter'
                    CHECK (tier IN ('starter','rising','trusted','top')),
    affiliate_mode  TEXT        NOT NULL DEFAULT 'own'
                    CHECK (affiliate_mode IN ('own','platform')),
    is_verified     BOOLEAN     NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Creator'ın kendi affiliate hesapları (Model A). Komisyon doğrudan ona gider.
CREATE TABLE creator_affiliate_account (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    creator_id   BIGINT NOT NULL REFERENCES creator(id),
    merchant_id  BIGINT NOT NULL REFERENCES merchant(id),
    tracking_id  TEXT   NOT NULL,
    status       TEXT   NOT NULL DEFAULT 'active'
                 CHECK (status IN ('active','invalid','revoked')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT creator_affiliate_uniq UNIQUE (creator_id, merchant_id)
);

CREATE TABLE collection (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    creator_id  BIGINT      NOT NULL REFERENCES creator(id),
    slug        TEXT        NOT NULL,
    title       TEXT        NOT NULL,
    description TEXT,
    cover_url   TEXT,
    is_public   BOOLEAN     NOT NULL DEFAULT TRUE,
    position    INTEGER     NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT collection_slug_uniq UNIQUE (creator_id, slug)
);

CREATE TABLE collection_item (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    collection_id BIGINT  NOT NULL REFERENCES collection(id) ON DELETE CASCADE,
    product_id    BIGINT  NOT NULL REFERENCES product(id),
    preferred_offer_id BIGINT REFERENCES offer(id),
    note          TEXT,
    position      INTEGER NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT collection_item_uniq UNIQUE (collection_id, product_id)
);

CREATE TABLE follow (
    user_id     BIGINT NOT NULL REFERENCES app_user(id),
    creator_id  BIGINT NOT NULL REFERENCES creator(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, creator_id)
);

CREATE TABLE saved_item (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     BIGINT NOT NULL REFERENCES app_user(id),
    product_id  BIGINT NOT NULL REFERENCES product(id),
    source_creator_id BIGINT REFERENCES creator(id),   -- wishlist attribution
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT saved_item_uniq UNIQUE (user_id, product_id)
);

-- Fiyat, stok ve beden alarmları tek tabloda. Hepsi e-posta ile gider.
CREATE TABLE alert (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id       BIGINT  NOT NULL REFERENCES app_user(id),
    product_id    BIGINT  NOT NULL REFERENCES product(id),
    kind          TEXT    NOT NULL
                  CHECK (kind IN ('price_drop','any_drop','restock','size_restock')),
    target_price  BIGINT,                    -- price_drop için zorunlu
    size_norm     TEXT,                      -- size_restock için zorunlu
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    triggered_at  TIMESTAMPTZ,
    notified_at   TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT alert_uniq UNIQUE (user_id, product_id, kind, size_norm),
    CONSTRAINT alert_price_target CHECK (kind <> 'price_drop' OR target_price IS NOT NULL),
    CONSTRAINT alert_size_target  CHECK (kind <> 'size_restock' OR size_norm IS NOT NULL)
);
CREATE INDEX alert_active_idx ON alert (product_id) WHERE is_active;

-- ---------------------------------------------------------------------------
-- ATTRIBUTION — merchant'a giden her çıkış buradan geçer
-- ---------------------------------------------------------------------------

CREATE TABLE click (
    id            UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),  -- click_id
    user_id       BIGINT      REFERENCES app_user(id),                 -- anonim olabilir
    session_id    TEXT        NOT NULL,
    creator_id    BIGINT      REFERENCES creator(id),
    offer_id      BIGINT      NOT NULL REFERENCES offer(id),
    product_id    BIGINT      REFERENCES product(id),
    channel       TEXT        NOT NULL
                  CHECK (channel IN ('web','mcp','extension','api','prefix_link')),
    surface       TEXT,                    -- 'search','collection','alert','compare'
    price_at_click BIGINT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    source_similarity_kind TEXT
                  CHECK (source_similarity_kind IN ('same','visual','semantic','substitute')),
    result_position SMALLINT
);
CREATE INDEX click_creator_time_idx ON click (creator_id, created_at DESC);
CREATE INDEX click_session_idx      ON click (session_id, created_at DESC);
CREATE INDEX click_offer_time_idx   ON click (offer_id, created_at DESC);

CREATE TABLE conversion (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    click_id     UUID        REFERENCES click(id),
    merchant_id  BIGINT      NOT NULL REFERENCES merchant(id),
    creator_id   BIGINT      REFERENCES creator(id),
    external_order_id TEXT,
    order_value  BIGINT      NOT NULL,
    commission   BIGINT,
    status       TEXT        NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','confirmed','cancelled','paid')),
    occurred_at  TIMESTAMPTZ NOT NULL,
    reconciled_at TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT conversion_external_uniq UNIQUE (merchant_id, external_order_id)
);
CREATE INDEX conversion_creator_idx ON conversion (creator_id, occurred_at DESC);

-- ---------------------------------------------------------------------------
-- MALİYET ÖLÇÜMÜ — birim ekonomisi bu tablodan okunur
-- ---------------------------------------------------------------------------

CREATE TABLE api_usage (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    session_id    TEXT,
    user_id       BIGINT REFERENCES app_user(id),
    b2b_client_id BIGINT,                  -- Faz 4
    operation     TEXT        NOT NULL,    -- 'visual_search','semantic_search','review_summary'
    model_version TEXT,
    units         INTEGER     NOT NULL DEFAULT 1,
    cost_micros   BIGINT      NOT NULL DEFAULT 0,   -- TRY milyonda bir
    cache_hit     BOOLEAN     NOT NULL DEFAULT FALSE,
    latency_ms    INTEGER     CHECK (latency_ms IS NULL OR latency_ms BETWEEN 0 AND 600000), -- 0134
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX api_usage_session_idx ON api_usage (session_id, created_at DESC);
CREATE INDEX api_usage_daily_idx   ON api_usage (created_at, operation);

-- ---------------------------------------------------------------------------
-- ARAMA HAKKI — 0034 (docs/decisions/0047)
-- Fotograf ve link aramasi buradan harcar; metin aramasi dokunmaz.
-- `api_usage` saglayici maliyetinin defteridir, bu tablolar hak defteridir.
-- `bonus_ledger` APPEND-ONLY: arilla_app yalnizca SELECT + INSERT.
-- ---------------------------------------------------------------------------

CREATE TABLE ai_quota_day (
    user_id      BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    day          DATE        NOT NULL,
    -- Satir acildigi andaki limit; ortam degiskeni gun icinde degisirse o
    -- gunun hakki geriye donuk degismez.
    daily_limit  INTEGER     NOT NULL CHECK (daily_limit >= 0),
    used         INTEGER     NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, day),
    CONSTRAINT ai_quota_day_used_within_limit CHECK (used >= 0 AND used <= daily_limit)
);

CREATE TABLE bonus_account (
    user_id     BIGINT      PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    balance     INTEGER     NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT bonus_account_balance_non_negative CHECK (balance >= 0)
);

-- Pahali aramanin hak kaydi. `id` sunucuda uretilen arama kimligidir.
-- Durum makinesi: reserved -> settled | refunded; geri donus yok (uygulama
-- kosullu UPDATE ... WHERE state = 'reserved' kullanir).
CREATE TABLE ai_search_charge (
    id               UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id          BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    operation        TEXT        NOT NULL CHECK (operation IN ('visual_search','link_search')),
    -- Istemcinin form basina urettigi opak anahtar; yalnizca kullanici
    -- icinde tekillestirme icindir, hicbir deger tasimaz.
    request_key      TEXT        NOT NULL CHECK (char_length(request_key) BETWEEN 8 AND 100),
    cost             INTEGER     NOT NULL CHECK (cost > 0),
    day              DATE        NOT NULL,
    from_daily       INTEGER     NOT NULL CHECK (from_daily >= 0),
    from_bonus       INTEGER     NOT NULL CHECK (from_bonus >= 0),
    state            TEXT        NOT NULL DEFAULT 'reserved'
                     CHECK (state IN ('reserved','settled','refunded')),
    image_upload_id  BIGINT      REFERENCES image_upload(id) ON DELETE SET NULL,
    link_request_id  UUID        REFERENCES link_resolution_request(id) ON DELETE SET NULL,
    -- Kararli kod: 'provider_error','provider_unavailable','internal_error',
    -- 'link_failed','link_stale','queue_unavailable'
    refund_reason    TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    finalized_at     TIMESTAMPTZ,
    CONSTRAINT ai_search_charge_split CHECK (from_daily + from_bonus = cost),
    CONSTRAINT ai_search_charge_finalized CHECK ((state = 'reserved') = (finalized_at IS NULL)),
    CONSTRAINT ai_search_charge_refund_reason CHECK ((state = 'refunded') = (refund_reason IS NOT NULL)),
    CONSTRAINT ai_search_charge_ref_kind CHECK (
        (operation = 'visual_search' AND link_request_id IS NULL) OR
        (operation = 'link_search' AND image_upload_id IS NULL)
    ),
    CONSTRAINT ai_search_charge_request_key_unique UNIQUE (user_id, request_key)
);
-- Kullanici basina ayni anda tek pahali arama.
CREATE UNIQUE INDEX ai_search_charge_one_active
    ON ai_search_charge (user_id) WHERE state = 'reserved';
CREATE INDEX ai_search_charge_user_idx
    ON ai_search_charge (user_id, created_at DESC);
-- Gunluk supurme: askida kalan ayirmalar.
CREATE INDEX ai_search_charge_reserved_idx
    ON ai_search_charge (created_at) WHERE state = 'reserved';
-- Link durum sorgusundan harcamaya.
CREATE INDEX ai_search_charge_link_request_idx
    ON ai_search_charge (link_request_id) WHERE link_request_id IS NOT NULL;

-- Davet. `inviter_user_id` davet edenin hesabi silinince NULL olur;
-- davet edilenin hesabi silinince satir gider.
CREATE TABLE referral (
    id                    BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    inviter_user_id       BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    invitee_user_id       BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    status                TEXT        NOT NULL DEFAULT 'pending'
                          CHECK (status IN ('pending','qualified')),
    qualifying_charge_id  UUID        REFERENCES ai_search_charge(id) ON DELETE SET NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    qualified_at          TIMESTAMPTZ,
    CONSTRAINT referral_invitee_unique UNIQUE (invitee_user_id),
    CONSTRAINT referral_not_self CHECK (inviter_user_id IS DISTINCT FROM invitee_user_id),
    CONSTRAINT referral_qualified_at CHECK ((status = 'qualified') = (qualified_at IS NOT NULL))
);
CREATE INDEX referral_inviter_idx
    ON referral (inviter_user_id, created_at DESC) WHERE inviter_user_id IS NOT NULL;

-- Bonus defteri (append-only). Her bakiye degisikligi tam bir satir;
-- `idempotency_key` ayni odulun/iadenin ikinci kez yazilmasini engeller:
-- 'charge:<id>', 'refund:<id>', 'referral:<id>:inviter',
-- 'referral:<id>:invitee', 'feedback_first:<user_id>'.
CREATE TABLE bonus_ledger (
    id               BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id          BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    delta            INTEGER     NOT NULL CHECK (delta <> 0),
    -- Tavan kirpmasindan onceki tutar (odullerde); iade/harcamada delta ile ayni.
    requested        INTEGER     NOT NULL CHECK (requested <> 0),
    balance_after    INTEGER     NOT NULL CHECK (balance_after >= 0),
    reason           TEXT        NOT NULL CHECK (reason IN (
                         'search_charge','search_refund','referral_inviter',
                         'referral_invitee','feedback_first','admin_grant','campaign')),
    idempotency_key  TEXT        NOT NULL,
    charge_id        UUID        REFERENCES ai_search_charge(id) ON DELETE CASCADE,
    referral_id      BIGINT      REFERENCES referral(id) ON DELETE SET NULL,
    actor_user_id    BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT bonus_ledger_idempotency_key_unique UNIQUE (idempotency_key),
    CONSTRAINT bonus_ledger_sign CHECK ((reason = 'search_charge') = (delta < 0))
);
CREATE INDEX bonus_ledger_user_idx ON bonus_ledger (user_id, created_at DESC, id DESC);


-- ---------------------------------------------------------------------------
-- PAZARLAMA E-POSTASI KAMPANYALARI — 0035 (docs/decisions/0048)
-- ---------------------------------------------------------------------------
-- Rıza tek kaynaktır: `user_consent` (`marketing_email`, en son satır). Alıcı
-- adresi saklanmaz; gönderim anında `app_user.email`'den okunur ve rıza
-- yeniden denetlenir. UNIQUE (campaign_id, user_id) çift gönderimi motorda
-- engeller.

CREATE TABLE marketing_campaign (
    id                    BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    public_id             UUID        NOT NULL DEFAULT uuid_generate_v4() UNIQUE,
    -- Yalnizca yonetimde gorunen ic ad.
    title                 TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
    subject               TEXT        NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 150),
    -- Duz metin: paragraflar bos satirla ayrilir, https baglantilari
    -- otomatik baglanir. HTML DEGILDIR; render sirasinda kacirilir.
    body                  TEXT        NOT NULL CHECK (char_length(body) BETWEEN 1 AND 10000),
    status                TEXT        NOT NULL DEFAULT 'draft'
                          CHECK (status IN ('draft','sending','completed','partially_failed',
                                            'failed','cancelled')),
    -- Her icerik degisikliginde artar. Gercek gonderim, yoneticinin onayladigi
    -- surumle ve o surumun test gonderimiyle eslesmek zorundadir.
    content_version       INTEGER     NOT NULL DEFAULT 1 CHECK (content_version >= 1),
    tested_version        INTEGER     CHECK (tested_version IS NULL OR tested_version >= 1),
    created_by            BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    updated_by            BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    send_requested_by     BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    send_started_at       TIMESTAMPTZ,
    completed_at          TIMESTAMPTZ,
    cancelled_at          TIMESTAMPTZ,
    -- Gonderim baslarken olusturulan teslim satiri sayisi (o anki uygun alici).
    recipient_count       INTEGER     CHECK (recipient_count IS NULL OR recipient_count >= 0),
    -- Son toplu islemin yapilandirma/islem hatasi (kod; deger ya da adres degil).
    last_error_code       TEXT        CHECK (last_error_code IS NULL OR last_error_code ~ '^[a-z_]{1,40}$'),
    last_error_at         TIMESTAMPTZ,
    CONSTRAINT marketing_campaign_send_started CHECK (
        (status IN ('draft') AND send_started_at IS NULL) OR
        (status IN ('sending','completed','partially_failed','failed') AND send_started_at IS NOT NULL) OR
        status = 'cancelled'
    ),
    CONSTRAINT marketing_campaign_completed CHECK (
        (status IN ('completed','partially_failed','failed')) = (completed_at IS NOT NULL)
    ),
    CONSTRAINT marketing_campaign_cancelled CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
);
CREATE INDEX marketing_campaign_created_idx
    ON marketing_campaign (created_at DESC, id DESC);
-- Toplu islemcinin taradigi tek kume.
CREATE INDEX marketing_campaign_sending_idx
    ON marketing_campaign (id) WHERE status = 'sending';

-- Alici basina teslim. Durum makinesi:
--   pending -> sending -> sent
--                      -> pending (gecici hata, attempt_count < sinir)
--                      -> failed  (kalici hata, deneme siniri, belirsiz sonuc)
--   pending -> skipped (gonderim aninda artik uygun degil, iptal)
-- `sending` satiri yalnizca bir islemcide; askida kalan `sending` YENIDEN
-- DENENMEZ (saglayici almis olabilir) ve `unknown_outcome` ile kapanir.
CREATE TABLE marketing_campaign_delivery (
    id                      BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    campaign_id             BIGINT      NOT NULL REFERENCES marketing_campaign(id) ON DELETE CASCADE,
    user_id                 BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    state                   TEXT        NOT NULL DEFAULT 'pending'
                            CHECK (state IN ('pending','sending','sent','failed','skipped')),
    attempt_count           SMALLINT    NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    next_attempt_at         TIMESTAMPTZ,
    claimed_at              TIMESTAMPTZ,
    sent_at                 TIMESTAMPTZ,
    -- Bizim urettigimiz Message-ID basligi: ileride saglayici olaylariyla
    -- (bounce/complaint) eslestirmek icin. Adres icermez.
    provider_message_id     TEXT        CHECK (provider_message_id IS NULL OR char_length(provider_message_id) <= 255),
    failure_code            TEXT        CHECK (failure_code IS NULL OR failure_code IN (
                                'invalid_recipient','provider_rejected','temporary_error',
                                'configuration_error','unknown_outcome')),
    skip_reason             TEXT        CHECK (skip_reason IS NULL OR skip_reason IN (
                                'not_eligible','account_deleted','cancelled')),
    -- Saglayicinin dondurdugu kisa kod (EENVELOPE, 550 ...); ham mesaj DEGIL.
    provider_error_code     TEXT        CHECK (provider_error_code IS NULL OR provider_error_code ~ '^[A-Z0-9_]{1,32}$'),
    unsubscribe_token_hash  TEXT        UNIQUE CHECK (unsubscribe_token_hash IS NULL OR unsubscribe_token_hash ~ '^[0-9a-f]{64}$'),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT marketing_campaign_delivery_once UNIQUE (campaign_id, user_id),
    CONSTRAINT marketing_campaign_delivery_sent CHECK ((state = 'sent') = (sent_at IS NOT NULL)),
    CONSTRAINT marketing_campaign_delivery_failed CHECK ((state = 'failed') = (failure_code IS NOT NULL)),
    CONSTRAINT marketing_campaign_delivery_skipped CHECK ((state = 'skipped') = (skip_reason IS NOT NULL)),
    CONSTRAINT marketing_campaign_delivery_claimed CHECK (state <> 'sending' OR claimed_at IS NOT NULL)
);
-- Islemcinin siradaki isi: kampanya icinde bekleyen satirlar.
CREATE INDEX marketing_campaign_delivery_pending_idx
    ON marketing_campaign_delivery (campaign_id, id) WHERE state = 'pending';
-- Askida kalan gonderim taramasi.
CREATE INDEX marketing_campaign_delivery_sending_idx
    ON marketing_campaign_delivery (claimed_at) WHERE state = 'sending';
-- Durum sayimlari (yonetim ekrani).
CREATE INDEX marketing_campaign_delivery_state_idx
    ON marketing_campaign_delivery (campaign_id, state);
-- Hesap disa aktarimi ve kullanici bazli sorgu.
CREATE INDEX marketing_campaign_delivery_user_idx
    ON marketing_campaign_delivery (user_id) WHERE user_id IS NOT NULL;

-- Uygunluk sorgusu `marketing_email` rizasinin en son satirini kullanici
-- basina okur; esit `granted_at`'te `id` karar verir.
CREATE INDEX user_consent_marketing_latest_idx
    ON user_consent (user_id, granted_at DESC, id DESC) WHERE kind = 'marketing_email';

-- Ayni adresi (buyuk/kucuk harf farkiyla) tasiyan iki hesap ayni kampanyayi
-- iki kez almaz: uygunluk sorgusu en kucuk `id`'yi secer ve bunu bu
-- indeksle arar. `app_user.email` UNIQUE kisiti harfe duyarlidir.
CREATE INDEX app_user_email_lower_idx
    ON app_user (lower(email)) WHERE email IS NOT NULL;


-- ---------------------------------------------------------------------------
-- İŞ KUYRUĞU KAYDI (Redis kuyruğunun kalıcı izi)
-- ---------------------------------------------------------------------------

CREATE TABLE ingest_run (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    merchant_id  BIGINT      NOT NULL REFERENCES merchant(id),
    started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at  TIMESTAMPTZ,
    status       TEXT        NOT NULL DEFAULT 'running'
                 CHECK (status IN ('running','success','partial','failed')),
    offers_seen      INTEGER NOT NULL DEFAULT 0,
    offers_created   INTEGER NOT NULL DEFAULT 0,
    offers_updated   INTEGER NOT NULL DEFAULT 0,
    price_points_written INTEGER NOT NULL DEFAULT 0,
    error_text   TEXT,
    -- 0065: besleme/surum baglami, sayaclar, yeniden deneme, kontrol noktasi.
    feed_source_id     BIGINT   REFERENCES feed_source(id),
    snapshot_id        BIGINT   REFERENCES source_snapshot(id),
    offers_unchanged   INTEGER  NOT NULL DEFAULT 0,
    offers_deactivated INTEGER  NOT NULL DEFAULT 0,
    records_rejected   INTEGER  NOT NULL DEFAULT 0,
    attempt            SMALLINT NOT NULL DEFAULT 1 CHECK (attempt >= 1),
    next_retry_at      TIMESTAMPTZ,
    checkpoint         JSONB    CHECK (checkpoint IS NULL OR jsonb_typeof(checkpoint) = 'object'),
    updated_at         TIMESTAMPTZ
);
CREATE INDEX ingest_run_merchant_idx ON ingest_run (merchant_id, started_at DESC);
CREATE INDEX ingest_run_feed_source_idx ON ingest_run (feed_source_id, started_at DESC)
    WHERE feed_source_id IS NOT NULL;

-- 0041 (docs/decisions/0052): is kosusu gecmisi (collect, resolve, enrich,
-- similarity, cron uclari). Isletim sinyali; denetim/analitik/log DEGIL.
-- 180 gun saklanir. Yeniden deneme / simdi calistir yok.
CREATE TABLE job_run (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    job           TEXT        NOT NULL CHECK (job ~ '^[a-z][a-z0-9_]{1,39}$'),
    trigger       TEXT        NOT NULL DEFAULT 'manual' CHECK (trigger IN ('manual','cron','worker')),
    status        TEXT        NOT NULL DEFAULT 'running'
                  CHECK (status IN ('running','success','partial','failed')),
    started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at   TIMESTAMPTZ,
    detail        JSONB       NOT NULL DEFAULT '{}'::jsonb
                  CHECK (jsonb_typeof(detail) = 'object' AND pg_column_size(detail) <= 4096),
    error_summary TEXT        CHECK (error_summary IS NULL OR char_length(error_summary) <= 500),
    CONSTRAINT job_run_finished CHECK ((status = 'running') = (finished_at IS NULL))
);
CREATE INDEX job_run_job_idx ON job_run (job, started_at DESC);

-- ---------------------------------------------------------------------------
-- YÖNETİM DENETİM KAYDI (0027, docs/decisions/0039)
-- /yonetim mutasyonları mutasyonla AYNI işlemde buraya yazılır. Yalnızca
-- güvenlik/denetim olayları: işletim (ingest_run), hata ve analitik değil.
-- Parola, token, çerez, IP, user agent YAZILMAZ; before/after yalnızca
-- kodda izin listesine alınmış hassas olmayan alanlardır.
-- APPEND-ONLY: arilla_app yalnızca SELECT + INSERT.
-- ---------------------------------------------------------------------------

CREATE TABLE admin_audit_event (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_user_id BIGINT      REFERENCES app_user(id) ON DELETE SET NULL, -- 0039: silinen aktor NULL, satir kalir
    actor_role    TEXT        NOT NULL,          -- işlem anındaki rol
    action        TEXT        NOT NULL,          -- 'matching.approve', 'lexicon.update'
    target_type   TEXT        NOT NULL,          -- 'match_candidate', 'lexicon'
    target_id     TEXT        NOT NULL,
    before        JSONB,
    after         JSONB,
    reason        TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_event_time_idx   ON admin_audit_event (created_at DESC);
CREATE INDEX admin_audit_event_target_idx ON admin_audit_event (target_type, target_id, created_at DESC);
CREATE INDEX admin_audit_event_actor_idx  ON admin_audit_event (actor_user_id, created_at DESC);

-- 0039: rol degisikligi motorda denetlenir (docs/decisions/0050). Her
-- `app_user.role` degisikligi (ve 'user' disi rolle acilan hesap) ayni
-- islemde `users.role_change` satiri yazar; aktor istege bagli
-- `arilla.audit_actor_*` oturum ayarlarindan, baglanan rol `after.dbRole`.
CREATE TRIGGER app_user_role_change_audit
    AFTER INSERT OR UPDATE OF role ON app_user
    FOR EACH ROW EXECUTE FUNCTION audit_app_user_role_change();

-- ---------------------------------------------------------------------------
-- ARAMA — detaylar docs/search.md
-- ---------------------------------------------------------------------------

-- Ayrıştırma sonucu cache'i. Aynı sorgu iki kez modele gitmez.
CREATE TABLE query_resolution (
    query_norm      TEXT        PRIMARY KEY,
    parsed          JSONB       NOT NULL,
    candidate_categories BIGINT[],
    needs_clarification  BOOLEAN NOT NULL DEFAULT FALSE,
    parser_tier     SMALLINT    NOT NULL,      -- 2 = sözlük, 3 = model
    hit_count       INTEGER     NOT NULL DEFAULT 1,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- 0077: hit_count indeksi kaldirildi (her isabette artan kolon; HOT engelliyordu).

-- 0040 (docs/decisions/0052): arama kalitesi gunluk ozeti. OLAY tablosu degil;
-- (gun, normalize sorgu) basina tek satir, kimlik YOK, 90 gun saklanir.
-- E-posta/telefon/adres/uzun rakam iceren sorgular hic yazilmaz (core).
CREATE TABLE search_query_day (
    day                DATE        NOT NULL,
    query_norm         TEXT        NOT NULL CHECK (char_length(query_norm) BETWEEN 1 AND 200),
    searches           INTEGER     NOT NULL DEFAULT 0 CHECK (searches >= 0),
    zero_results       INTEGER     NOT NULL DEFAULT 0 CHECK (zero_results >= 0),
    fallbacks          INTEGER     NOT NULL DEFAULT 0 CHECK (fallbacks >= 0),
    clarifications     INTEGER     NOT NULL DEFAULT 0 CHECK (clarifications >= 0),
    last_result_count  INTEGER     CHECK (last_result_count IS NULL OR last_result_count >= 0),
    parser_tier        SMALLINT    CHECK (parser_tier IS NULL OR parser_tier BETWEEN 1 AND 3),
    unrecognized_terms TEXT[]      NOT NULL DEFAULT '{}' CHECK (cardinality(unrecognized_terms) <= 8),
    last_seen_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (day, query_norm)
);

-- 0044 (docs/decisions/0059): cevrimdisi model sorgu yorumu onbellegi. Toplu is
-- yazar, istek yolu yalnizca okur. Kimlik (sorgu, taksonomi ozeti, model);
-- kullanici/oturum/IP YOK, ham model yaniti YOK. Saglayici hatasi satir uretmez.
CREATE TABLE query_interpretation (
    id              BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    query_norm      TEXT        NOT NULL CHECK (char_length(query_norm) BETWEEN 1 AND 200),
    taxonomy_hash   TEXT        NOT NULL CHECK (taxonomy_hash ~ '^[0-9a-f]{64}$'),
    model_version   TEXT        NOT NULL CHECK (char_length(model_version) BETWEEN 1 AND 100),
    status          TEXT        NOT NULL CHECK (status IN ('accepted', 'empty', 'invalid')),
    interpretation  JSONB,                     -- dogrulanmis yorum, yalnizca accepted
    rejected        JSONB       NOT NULL DEFAULT '[]'::jsonb  -- [{path, reason}] sabit kodlar
                    CHECK (jsonb_typeof(rejected) = 'array' AND pg_column_size(rejected) <= 2048),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT query_interpretation_identity UNIQUE (query_norm, taxonomy_hash, model_version),
    CONSTRAINT query_interpretation_accepted_value CHECK ((status = 'accepted') = (interpretation IS NOT NULL)),
    CONSTRAINT query_interpretation_value_shape CHECK (interpretation IS NULL OR jsonb_typeof(interpretation) = 'object')
);

-- Sözlükler. Veritabanında tutulur ki yeni eşanlamlı için sürüm çıkmasın.
CREATE TABLE lexicon (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind        TEXT   NOT NULL
                CHECK (kind IN ('color','category','brand','size','material','style','synonym')),
    surface     TEXT   NOT NULL,              -- 'spor ayakkabı'
    normalized  TEXT   NOT NULL,              -- 'ayakkabi/sneaker'
    weight      REAL   NOT NULL DEFAULT 1.0,
    CONSTRAINT lexicon_uniq UNIQUE (kind, surface)
);
CREATE INDEX lexicon_surface_idx ON lexicon (surface);

-- ---------------------------------------------------------------------------
-- NEGATIF ESLESME KURAL SETI (0122, karar 0225)
-- ---------------------------------------------------------------------------
-- 0122 — negatif eslesme kural seti, surumleri, adaylari, urun rolu ve sayaclari (docs/decisions/0225)
--
-- Kural kelime degil iliskidir: urun TURU (search_rule_type) evrensel aksesuar SINIFINA
-- (search_rule_class) kural (search_negative_rule) ile baglanir; yuzeyler (tr/en/de) ayri tabloda.
-- Bu dort tablo TASLAKTIR: yonetim paneli duzenler (row_version ile iyimser kilit). Arama istek
-- yolu taslagi OKUMAZ; yalniz search_rule_set'teki etkin, derlenmis anlik goruntuyu okur. Yayin tek
-- islemde yeni surum satiri yazar ve onu etkinlestirir; geri alma onceki surumu etkinlestirir.
-- Etkin surum yoksa uygulama koddaki yerlesik seti (surum 0) kullanir: tablolar bos kalabilir.
--
-- search_rule_candidate: Python madencilik isinin onerileri (services/ingest). Onay = taslak satiri.
-- product_search_role: Python toplu isinin urun basina rolu; YALNIZ rol > 0 yazilir (yokluk = ana
--   urun), boylece tablo katalogdan kucuk kalir ve product satirina yazilmaz (WAL, karar 0185).
-- search_rule_day: kural basina gunluk sayac; sorgu metni YOK (KVKK).
--
-- Yalnizca ekleme; mevcut tablolara dokunmaz. Geri alma: once kod (SEARCH_RULES_MODE=off), tablolar
-- zararsiz kalabilir.

CREATE TABLE IF NOT EXISTS search_rule_type (
    id          TEXT        PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9_]{1,39}$'),
    enabled     BOOLEAN     NOT NULL DEFAULT TRUE,
    note        TEXT        CHECK (note IS NULL OR char_length(note) <= 200),
    row_version INTEGER     NOT NULL DEFAULT 1 CHECK (row_version > 0),
    updated_by  BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS search_rule_class (
    id          TEXT        PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9_]{1,39}$'),
    kind        TEXT        NOT NULL
                CHECK (kind IN ('accessory', 'part', 'consumable', 'sample', 'empty_container', 'cover')),
    enabled     BOOLEAN     NOT NULL DEFAULT TRUE,
    note        TEXT        CHECK (note IS NULL OR char_length(note) <= 200),
    row_version INTEGER     NOT NULL DEFAULT 1 CHECK (row_version > 0),
    updated_by  BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Yuzey: ya bir ture ya bir sinifa aittir. surface katlanmis bicimdedir (foldForMatch).
CREATE TABLE IF NOT EXISTS search_rule_surface (
    id          BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    type_id     TEXT        REFERENCES search_rule_type(id) ON DELETE CASCADE,
    class_id    TEXT        REFERENCES search_rule_class(id) ON DELETE CASCADE,
    lang        TEXT        NOT NULL CHECK (lang IN ('tr', 'en', 'de')),
    surface     TEXT        NOT NULL CHECK (surface ~ '^[a-z0-9äß]+( [a-z0-9äß]+){0,3}$'),
    match       TEXT        NOT NULL CHECK (match IN ('word', 'stem', 'suffix')),
    strength    TEXT        NOT NULL DEFAULT 'weak' CHECK (strength IN ('strong', 'weak')),
    enabled     BOOLEAN     NOT NULL DEFAULT TRUE,
    source      TEXT        NOT NULL CHECK (source IN ('builtin', 'manual', 'mined')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT search_rule_surface_owner CHECK ((type_id IS NULL) <> (class_id IS NULL)),
    CONSTRAINT search_rule_surface_suffix_single CHECK (match <> 'suffix' OR position(' ' IN surface) = 0),
    CONSTRAINT search_rule_surface_uniq UNIQUE NULLS NOT DISTINCT (type_id, class_id, lang, surface, match)
);
CREATE INDEX IF NOT EXISTS search_rule_surface_class_idx ON search_rule_surface (class_id);

CREATE TABLE IF NOT EXISTS search_negative_rule (
    id                BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- NULL: her turde (global); yalniz sinifin strong yuzeyleri uygulanir.
    type_id           TEXT        REFERENCES search_rule_type(id) ON DELETE CASCADE,
    class_id          TEXT        NOT NULL REFERENCES search_rule_class(id) ON DELETE CASCADE,
    behavior          TEXT        NOT NULL
                      CHECK (behavior IN ('soft_penalty', 'conditional_exclude', 'hard_exclude')),
    min_main_in_pool  SMALLINT    CHECK (min_main_in_pool BETWEEN 1 AND 100),
    enabled           BOOLEAN     NOT NULL DEFAULT TRUE,
    source            TEXT        NOT NULL CHECK (source IN ('builtin', 'manual', 'mined')),
    evidence          JSONB,
    row_version       INTEGER     NOT NULL DEFAULT 1 CHECK (row_version > 0),
    updated_by        BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT search_negative_rule_conditional_k
        CHECK (behavior <> 'conditional_exclude' OR min_main_in_pool IS NOT NULL),
    CONSTRAINT search_negative_rule_uniq UNIQUE NULLS NOT DISTINCT (type_id, class_id)
);

-- Yayinlanmis surumler. compiled: istek yolunun okudugu anlik goruntu (turler, siniflar, kurallar).
-- Tek etkin surum; yayinlanan icerik degistirilmez (yalniz state degisir).
CREATE TABLE IF NOT EXISTS search_rule_set (
    version       INTEGER     PRIMARY KEY CHECK (version > 0),
    state         TEXT        NOT NULL CHECK (state IN ('active', 'retired')),
    compiled      JSONB       NOT NULL,
    content_hash  TEXT        NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
    rule_count    INTEGER     NOT NULL CHECK (rule_count >= 0),
    published_by  BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    published_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    note          TEXT        CHECK (note IS NULL OR char_length(note) <= 500)
);
CREATE UNIQUE INDEX IF NOT EXISTS search_rule_set_one_active
    ON search_rule_set ((state)) WHERE state = 'active';

CREATE TABLE IF NOT EXISTS search_rule_candidate (
    id            BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    type_id       TEXT        NOT NULL,
    class_id      TEXT,
    lang          TEXT        NOT NULL CHECK (lang IN ('tr', 'en', 'de')),
    surface       TEXT        NOT NULL CHECK (surface ~ '^[a-z0-9äß]+( [a-z0-9äß]+){0,3}$'),
    -- destek, uyumluluk isareti kaldiraci, fiyat orani, ornek urun kimlikleri (en cok 20).
    stats         JSONB       NOT NULL,
    score         REAL        NOT NULL,
    status        TEXT        NOT NULL DEFAULT 'proposed'
                  CHECK (status IN ('proposed', 'accepted', 'rejected', 'stale')),
    miner_version SMALLINT    NOT NULL CHECK (miner_version > 0),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_by    BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    decided_at    TIMESTAMPTZ,
    CONSTRAINT search_rule_candidate_uniq UNIQUE (type_id, lang, surface)
);
CREATE INDEX IF NOT EXISTS search_rule_candidate_open_idx
    ON search_rule_candidate (status, score DESC) WHERE status = 'proposed';

CREATE TABLE IF NOT EXISTS product_search_role (
    product_id        BIGINT      PRIMARY KEY REFERENCES product(id) ON DELETE CASCADE,
    -- 1 aksesuar, 2 parca, 3 sarf/yedek, 4 numune, 5 bos kap, 6 ortu/kilif (0 yazilmaz: ana urun).
    role              SMALLINT    NOT NULL CHECK (role BETWEEN 1 AND 6),
    host_type         TEXT,
    class_id          TEXT,
    confidence        SMALLINT    NOT NULL CHECK (confidence BETWEEN 0 AND 100),
    rule_set_version  INTEGER     NOT NULL CHECK (rule_set_version >= 0),
    computed_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_search_role_version_idx
    ON product_search_role (rule_set_version);

CREATE TABLE IF NOT EXISTS search_rule_day (
    day               DATE        NOT NULL,
    rule_set_version  INTEGER     NOT NULL CHECK (rule_set_version >= 0),
    -- '' : plan duzeyi (kip, olumsuzluk, istisna) sayaci.
    rule_id           TEXT        NOT NULL DEFAULT '' CHECK (char_length(rule_id) <= 80),
    path              TEXT        NOT NULL CHECK (path IN ('text', 'semantic', 'hybrid', 'shadow')),
    outcome           TEXT        NOT NULL CHECK (outcome ~ '^[a-z_]{2,40}$'),
    n                 BIGINT      NOT NULL DEFAULT 0 CHECK (n >= 0),
    PRIMARY KEY (day, rule_set_version, rule_id, path, outcome)
);

-- ---------------------------------------------------------------------------
-- KİŞİSELLEŞTİRME VE KEŞİF
-- ---------------------------------------------------------------------------

-- Son gezilenler. Kullanıcı başına son 50 kayıtla sınırlı, eskisi silinir.
-- KVKK: kişisel veridir. Açık rıza gerekir, kullanıcı silebilmelidir.
CREATE TABLE product_view (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     BIGINT      REFERENCES app_user(id) ON DELETE CASCADE,
    session_id  TEXT        NOT NULL,
    product_id  BIGINT      NOT NULL REFERENCES product(id),
    viewed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX product_view_user_idx ON product_view (user_id, viewed_at DESC)
    WHERE user_id IS NOT NULL;

-- Kütüphane (0117, karar 0217): aramalarda ilk 3'te çıkan ürünlerin kişisel vitrini.
-- Sorgu/başlık/görsel/fiyat/kategori SAKLANMAZ; okurken güncel katalogdan gelir.
-- Rıza: personalization. Kullanıcı başına en çok 60 satır, 180 gün.
CREATE TABLE library_item (
    user_id          BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    product_id       BIGINT      NOT NULL REFERENCES product(id) ON DELETE CASCADE,
    first_added_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_surfaced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    best_rank        SMALLINT    NOT NULL CHECK (best_rank BETWEEN 1 AND 3),
    surfaced_count   INTEGER     NOT NULL DEFAULT 1 CHECK (surfaced_count >= 1),
    PRIMARY KEY (user_id, product_id)
);
CREATE INDEX library_item_user_recent_idx
    ON library_item (user_id, last_surfaced_at DESC, product_id DESC);
CREATE INDEX library_item_surfaced_idx ON library_item (last_surfaced_at);

-- Beden profili. Bir kez girilir, tüm sonuçlarda "senin bedenin var" filtresi
-- çalışır. Modada satın alma kararının kendisi budur.
CREATE TABLE user_size_profile (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id      BIGINT NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    category_path TEXT  NOT NULL,        -- 'ayakkabi', 'ust-giyim'
    size_norm    TEXT   NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT user_size_uniq UNIQUE (user_id, category_path)
);

-- KVKK rıza kayıtları. Neye, ne zaman rıza verildi. Geçmiş tablosu: kod
-- yalnızca INSERT yapar; güncel durum tür başına en son satır
-- (granted_at DESC, id DESC). 0037: çerez kategorileri ve aydınlatma kaydı
-- (`privacy_notice` RIZA DEĞİLDİR; gösterilen gizlilik metninin sürümü).
CREATE TABLE user_consent (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    kind        TEXT        NOT NULL
                CONSTRAINT user_consent_kind_check CHECK (kind IN (
                    'browsing_history','marketing_email','personalization','public_discovery',
                    'cookie_functional','cookie_analytics','cookie_marketing',
                    'privacy_notice','chat_image','adult_declaration','ai_chat')), -- 0063, 0173
    granted     BOOLEAN     NOT NULL,
    granted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    ip          INET,        -- yalnızca hesap izinleri; 1 yıl sonra NULL (0049)
    -- 0037 (docs/decisions/0049): kaynak ve metin sürümü. 0037 öncesi
    -- satırlarda NULL ("sürümsüz kayıt"); bu satırlar geçerlidir.
    source       TEXT        CHECK (source IS NULL OR source IN (
                     'account_settings','cookie_banner','cookie_sync','sign_in','unsubscribe_link',
                     'signup_default','onboarding','chat_image_prompt')), -- 0045, 0063
    text_version TEXT        CHECK (text_version IS NULL OR char_length(text_version) BETWEEN 1 AND 64)
);
CREATE INDEX user_consent_latest_idx ON user_consent (user_id, kind, granted_at DESC, id DESC); -- 0037

-- Trend listeleri. Haftalık toplu işle üretilir, sayfa statik servis edilir.
-- Arama, kaydetme ve tıklama sayılarından türetilir; editör gerekmez.
CREATE TABLE trend_snapshot (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug          TEXT        NOT NULL,        -- 'yaz-trend-parfumleri'
    title         TEXT        NOT NULL,
    description   TEXT,
    cover_url     TEXT,
    category_path TEXT,
    -- algorithmic: veriden otomatik üretilir, bakım gerektirmez
    -- editorial:   biri elle kürasyonlar, haftalık emek ister
    kind          TEXT        NOT NULL DEFAULT 'algorithmic'
                  CHECK (kind IN ('algorithmic','editorial')),
    -- Sponsorlu içerik HER ZAMAN etiketlenir. Organikten görsel olarak ayrılır.
    is_sponsored       BOOLEAN NOT NULL DEFAULT FALSE,
    sponsor_merchant_id BIGINT REFERENCES merchant(id),
    period_start  DATE        NOT NULL,
    period_end    DATE        NOT NULL,
    product_ids   BIGINT[]    NOT NULL,
    computed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    is_published  BOOLEAN     NOT NULL DEFAULT FALSE,
    CONSTRAINT trend_snapshot_uniq UNIQUE (slug, period_start),
    CONSTRAINT trend_sponsor_check CHECK (NOT is_sponsored OR sponsor_merchant_id IS NOT NULL)
);
CREATE INDEX trend_snapshot_live_idx ON trend_snapshot (slug, period_start DESC)
    WHERE is_published;

-- Keşfet akışı: "diğer kullanıcıların bulduları". İsimsizdir.
-- Toplu işle doldurulur, üç koruma kuralı orada uygulanır:
--   1. category.is_discoverable = TRUE olmalı
--   2. distinct_finder_count >= eşik (tek kişinin bulduğu ürün girmez)
--   3. found_label bulanıktır: "bu hafta", kesin zaman damgası değil
-- Ayrıca user_consent'te public_discovery reddedilmişse o kullanıcının
-- bulduğu ürünler hiç sayılmaz.
CREATE TABLE public_find (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id    BIGINT      NOT NULL REFERENCES product(id),
    -- curated: soğuk başlangıç için elle seçilmiş havuz
    -- organic:  gerçekten kullanıcılar tarafından bulunmuş
    -- Etiket ayrımı zorunludur: seçilmiş ürünler arayüzde ASLA
    -- "kullanıcıların bulduğu" diye gösterilmez.
    source        TEXT        NOT NULL DEFAULT 'organic'
                  CHECK (source IN ('curated','organic')),
    distinct_finder_count INTEGER,             -- curated için NULL
    found_label   TEXT,                        -- 'bu hafta'. curated için NULL.
    first_found_at DATE,                       -- gün hassasiyeti, saat değil
    rank_score    REAL        NOT NULL DEFAULT 0,
    computed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT public_find_uniq UNIQUE (product_id),
    -- organik kayıt eşiği geçmeden akışa giremez
    CONSTRAINT public_find_organic_check
        CHECK (source <> 'organic' OR distinct_finder_count IS NOT NULL)
);
CREATE INDEX public_find_rank_idx ON public_find (source, rank_score DESC);

-- Keşfet ızgarasının günlük rotasyonu. Tarihe göre deterministik üretilir,
-- böylece sayfa önbelleklenebilir ve aynı gün herkes aynısını görür.
-- Organik keşifler önce yerleştirilir, kalan boşluklar curated havuzdan dolar;
-- gerçek keşifler arttıkça curated payı kendiliğinden düşer.
CREATE TABLE discovery_slot (
    slot_date   DATE     NOT NULL,
    position    SMALLINT NOT NULL,
    product_id  BIGINT   NOT NULL REFERENCES product(id),
    source      TEXT     NOT NULL CHECK (source IN ('curated','organic')),
    PRIMARY KEY (slot_date, position)
);

-- ---------------------------------------------------------------------------
-- KULLANICI AKTİVİTESİ — 0036 (docs/decisions/0049)
-- ---------------------------------------------------------------------------
-- Üç sınıf karıştırılmaz: auth_event (güvenlik, rıza gerekmez),
-- user_activity_event (davranışsal analitik, YALNIZCA analitik rızasıyla,
-- tek core kapısından), user_activity_summary (liste ekranı COUNT yapmasın
-- diye kullanıcı başına tek satır). IP, ham user agent, token, istek
-- başlığı/gövdesi ve serbest JSON YOK. Geçmiş uydurulmaz: backfill yok,
-- NULL sayaç = bilinmiyor.

CREATE TABLE auth_event (
    id              BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id         BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    kind            TEXT        NOT NULL
                    CHECK (kind IN ('sign_up','sign_in','sign_out','session_revoked')),
    provider        TEXT        CHECK (provider IS NULL OR provider IN ('email','google','apple','phone')),
    session_id      UUID,       -- FK yok: oturum satırı çıkışta/sürede silinir
    device_class    TEXT        CHECK (device_class IS NULL OR device_class IN ('mobile','tablet','desktop','other')),
    browser_family  TEXT        CHECK (browser_family IS NULL OR browser_family IN
                                       ('chrome','safari','firefox','edge','samsung','opera','other')),
    country_code    TEXT        CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT auth_event_provider_required
        CHECK (kind NOT IN ('sign_up','sign_in') OR provider IS NOT NULL)
);
CREATE INDEX auth_event_user_idx ON auth_event (user_id, created_at DESC, id DESC);
CREATE INDEX auth_event_created_idx ON auth_event (created_at);
CREATE UNIQUE INDEX auth_event_one_sign_up ON auth_event (user_id) WHERE kind = 'sign_up';

CREATE TABLE user_activity_event (
    id            BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id       BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    kind          TEXT        NOT NULL
                  CHECK (kind IN ('search_submitted','product_viewed','merchant_exit')),
    channel       TEXT        NOT NULL DEFAULT 'web' CHECK (channel IN ('web','mcp','extension','api')),
    product_id    BIGINT      REFERENCES product(id) ON DELETE CASCADE,
    offer_id      BIGINT      REFERENCES offer(id) ON DELETE CASCADE,
    click_id      UUID        REFERENCES click(id) ON DELETE CASCADE,  -- referans; tıklama kopyalanmaz
    search_mode   TEXT        CHECK (search_mode IS NULL OR search_mode IN ('text')),
    query_norm    TEXT        CHECK (query_norm IS NULL OR char_length(query_norm) BETWEEN 1 AND 200),
    result_count  INTEGER     CHECK (result_count IS NULL OR result_count >= 0),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    event_id       UUID,                          -- 0061; sürüm 1 satırlarda NULL
    schema_version SMALLINT NOT NULL DEFAULT 1,   -- 0061; 1 = eski biçim, 2 = event_id zorunlu
    CONSTRAINT user_activity_event_schema_version_check CHECK (schema_version >= 1),
    CONSTRAINT user_activity_event_event_id_required CHECK (schema_version < 2 OR event_id IS NOT NULL),
    CONSTRAINT user_activity_event_shape CHECK (
        (kind = 'search_submitted' AND search_mode IS NOT NULL
            AND product_id IS NULL AND offer_id IS NULL AND click_id IS NULL)
        OR (kind = 'product_viewed' AND product_id IS NOT NULL
            AND offer_id IS NULL AND click_id IS NULL
            AND search_mode IS NULL AND query_norm IS NULL AND result_count IS NULL)
        OR (kind = 'merchant_exit' AND offer_id IS NOT NULL AND click_id IS NOT NULL
            AND search_mode IS NULL AND query_norm IS NULL AND result_count IS NULL)
    )
);
CREATE INDEX user_activity_event_user_idx ON user_activity_event (user_id, created_at DESC, id DESC);
CREATE INDEX user_activity_event_user_kind_idx ON user_activity_event (user_id, kind, created_at DESC);
CREATE INDEX user_activity_event_created_idx ON user_activity_event (created_at);
CREATE UNIQUE INDEX user_activity_event_user_event_id_uidx ON user_activity_event (user_id, event_id);

CREATE TABLE user_activity_summary (
    user_id                   BIGINT      PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    first_sign_in_at          TIMESTAMPTZ,      -- = app_user.created_at
    last_sign_in_at           TIMESTAMPTZ,
    last_active_at            TIMESTAMPTZ,      -- 15 dakikalık eşikle
    sign_in_count             INTEGER     CHECK (sign_in_count IS NULL OR sign_in_count >= 0),
    service_counters_since    TIMESTAMPTZ,
    last_device_class         TEXT,             -- CHECK'ler migration'da
    last_browser_family       TEXT,
    last_country_code         TEXT,
    search_count              INTEGER,          -- analitik: rızayla artar, geri almada NULL
    last_search_at            TIMESTAMPTZ,
    product_view_count        INTEGER,
    merchant_exit_count       INTEGER,
    analytics_counters_since  TIMESTAMPTZ,
    created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT user_activity_summary_service_counters
        CHECK ((sign_in_count IS NULL) = (service_counters_since IS NULL)),
    CONSTRAINT user_activity_summary_analytics_counters CHECK (
        (analytics_counters_since IS NULL AND search_count IS NULL AND product_view_count IS NULL
            AND merchant_exit_count IS NULL AND last_search_at IS NULL)
        OR (analytics_counters_since IS NOT NULL AND search_count IS NOT NULL
            AND product_view_count IS NOT NULL AND merchant_exit_count IS NOT NULL)
    )
);
CREATE INDEX user_activity_summary_last_active_idx
    ON user_activity_summary (last_active_at DESC, user_id DESC) WHERE last_active_at IS NOT NULL;

CREATE INDEX app_user_created_idx ON app_user (created_at DESC, id DESC);   -- 0036

-- 0038: yönetim kullanıcı araması (katlanmış ad/e-posta içinde LIKE). İfade
-- `foldedTextExpr` ile birebir aynı olmalı (0019 ile aynı katlama).
CREATE INDEX app_user_display_name_fold_trgm ON app_user
    USING gin (lower(translate(display_name, 'ıİIŞşÇçĞğÖöÜüÂâÎîÛû', 'iiissccggoouuaaiiuu')) gin_trgm_ops);
CREATE INDEX app_user_email_fold_trgm ON app_user
    USING gin (lower(translate(email, 'ıİIŞşÇçĞğÖöÜüÂâÎîÛû', 'iiissccggoouuaaiiuu')) gin_trgm_ops);
CREATE INDEX user_identity_email_fold_trgm ON user_identity
    USING gin (lower(translate(email, 'ıİIŞşÇçĞğÖöÜüÂâÎîÛû', 'iiissccggoouuaaiiuu')) gin_trgm_ops);
CREATE INDEX user_identity_display_name_fold_trgm ON user_identity
    USING gin (lower(translate(display_name, 'ıİIŞşÇçĞğÖöÜüÂâÎîÛû', 'iiissccggoouuaaiiuu')) gin_trgm_ops);

-- ---------------------------------------------------------------------------
-- ROLLER VE YETKİLER — append-only kuralı motorda
-- Gerçeği `packages/db/migrations/0010_append_only_grants.sql` oluşturur.
-- ---------------------------------------------------------------------------
--
-- İki rol vardır:
--   arilla      — şemanın sahibi. Migration'lar, partition üretimi, tohum
--                 verisi. Uygulama bu rolü ASLA kullanmaz.
--   arilla_app  — uygulama rolü. `apps/*` ve `services/ingest` bununla bağlanır.
--                 Superuser DEĞİLDİR; superuser olsaydı aşağıdaki REVOKE'lar
--                 atlanır ve kural sessizce etkisiz kalırdı.

CREATE ROLE arilla_app NOLOGIN;   -- parola depoya girmez, betikle verilir

GRANT USAGE ON SCHEMA public TO arilla_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO arilla_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO arilla_app;

-- CLAUDE.md 4. kural ve architecture.md: bu tablolar yalnızca INSERT alır.
-- Düzeltme gerekiyorsa yeni satır eklenir.
REVOKE UPDATE, DELETE, TRUNCATE ON price_point         FROM arilla_app;
REVOKE UPDATE, DELETE, TRUNCATE ON variant_stock_event FROM arilla_app;
REVOKE UPDATE, DELETE, TRUNCATE ON variant_price_event FROM arilla_app;   -- 0026
REVOKE UPDATE, DELETE, TRUNCATE ON admin_audit_event   FROM arilla_app;   -- 0027
REVOKE INSERT, DELETE, TRUNCATE ON early_access_counter FROM arilla_app;   -- 0050
REVOKE UPDATE, DELETE, TRUNCATE ON bonus_ledger        FROM arilla_app;   -- 0034
-- 0035: kampanya geçmişi silinmez (güncellenebilir, silinemez).
REVOKE DELETE, TRUNCATE ON marketing_campaign          FROM arilla_app;   -- 0035
REVOKE DELETE, TRUNCATE ON marketing_campaign_delivery FROM arilla_app;   -- 0035
-- 0036: değiştirilemez ama saklama süresi ve rıza geri alma için silinebilir.
REVOKE UPDATE, TRUNCATE ON auth_event          FROM arilla_app;           -- 0036
REVOKE UPDATE, TRUNCATE ON user_activity_event FROM arilla_app;           -- 0036
GRANT  UPDATE (query_norm) ON user_activity_event TO arilla_app;          -- 0036: 90 günde NULL
-- 0046: en az yetki; kullanilmayan iki yetki geri alinir.
REVOKE DELETE ON api_usage                 FROM arilla_app;   -- 0046 (kullanilmiyor; maliyet kaydi silinmez)
REVOKE UPDATE ON query_interpretation      FROM arilla_app;   -- 0046 (kullanilmiyor; saklama DELETE ile)

-- 0042 (karar 0057): Supabase'in `anon` / `authenticated` rolleri (yalnızca
-- Supabase'de vardır) `public` şemada hiçbir tablo, sequence ve kendi
-- fonksiyonumuzda yetki taşımaz; migration rolünün varsayılan yetkileri de
-- bu rollere vermez. Data API (PostgREST / pg_graphql) bu yüzden erişemez.
--   REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon, authenticated;
--   REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
--   ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;

-- price_point partition'larına doğrudan erişim yoktur. Partitioned tabloya
-- INSERT'te yetki ebeveyn üzerinde denetlenir; yönlendirme etkilenmez.
-- Yeni partition'lar için aynı REVOKE'u `scripts/partitions.ts` uygular.

-- 0054 (karar 0074): konusmali urun kesfi. Tam metin: migrations/0054_conversation.sql.
CREATE TABLE IF NOT EXISTS conversation (
    id                     UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id                BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    -- Normalize edilmis, birlestirilmis arama niyeti; NULL = henuz arama yok.
    current_search_intent  JSONB,
    -- Acik netlestirme sorusu (son asistan mesajinin `payload.question`i); NULL = yok.
    -- Sunucu "bu secenek gecerli mi" kontrolunu bundan yapar.
    pending_question       JSONB,
    -- Modelin onerdigi kisa baslik degil, ilk mesajin ilk 80 karakteri.
    title                  TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
    -- Atomik kira: model cagrisi suresince bir tur sahiplenir; sure dolunca duser.
    processing_until       TIMESTAMPTZ,
    message_count          INTEGER     NOT NULL DEFAULT 0 CHECK (message_count >= 0),
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_message_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT conversation_intent_shape CHECK (
        current_search_intent IS NULL OR (
            jsonb_typeof(current_search_intent) = 'object'
            AND pg_column_size(current_search_intent) <= 4096)
    ),
    CONSTRAINT conversation_question_shape CHECK (
        pending_question IS NULL OR (
            jsonb_typeof(pending_question) = 'object'
            AND pg_column_size(pending_question) <= 4096)
    )
);

CREATE INDEX IF NOT EXISTS conversation_user_recent_idx
    ON conversation (user_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS conversation_last_message_idx
    ON conversation (last_message_at);

CREATE TABLE IF NOT EXISTS chat_message (
    id                 BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    conversation_id    UUID        NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
    seq                INTEGER     NOT NULL CHECK (seq >= 1),
    role               TEXT        NOT NULL CHECK (role IN ('user', 'assistant')),
    -- user: text | option | skip; assistant: clarify | search | notice.
    kind               TEXT        NOT NULL,
    content            TEXT        NOT NULL CHECK (char_length(content) BETWEEN 1 AND 2000),
    -- clarify: {question}; search: {intent, source}; option: {questionId, value}.
    payload            JSONB,
    -- Istemcinin tur basina urettigi opak anahtar; yalnizca tekillestirme icindir.
    client_request_id  TEXT        CHECK (client_request_id IS NULL
                                          OR char_length(client_request_id) BETWEEN 8 AND 100),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chat_message_order UNIQUE (conversation_id, seq),
    CONSTRAINT chat_message_role_kind CHECK (
        (role = 'user' AND kind IN ('text', 'option', 'skip'))
        OR (role = 'assistant' AND kind IN ('clarify', 'search', 'notice'))
    ),
    CONSTRAINT chat_message_payload_shape CHECK (
        payload IS NULL OR (jsonb_typeof(payload) = 'object' AND pg_column_size(payload) <= 4096)
    )
);

-- Ayni tur iki kez gonderilemez; yalnizca kullanici mesajlarinda anahtar var.
CREATE UNIQUE INDEX IF NOT EXISTS chat_message_request_unique
    ON chat_message (conversation_id, client_request_id)
    WHERE client_request_id IS NOT NULL;

REVOKE UPDATE ON chat_message FROM arilla_app;

-- 0055 (karar 0075): sohbet sonuc geri bildirimi. Tam metin: migrations/0055_chat_result_feedback.sql.
CREATE TABLE IF NOT EXISTS chat_result_feedback (
    message_id       BIGINT      PRIMARY KEY REFERENCES chat_message(id) ON DELETE CASCADE,
    conversation_id  UUID        NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
    helpful          BOOLEAN     NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_result_feedback_conversation_idx
    ON chat_result_feedback (conversation_id);

-- 0056 (karar 0077): editoryal trend koleksiyonlari. Tam metin (50 trendlik tohum dahil):
-- migrations/0056_trend_collections.sql.
CREATE TABLE IF NOT EXISTS trend (
    id              BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug            TEXT        NOT NULL,
    title           TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
    description     TEXT        NOT NULL CHECK (char_length(description) BETWEEN 1 AND 280),
    -- Konu grubu (arayuz sekmesi). 'genel' = kampanya/ortak temalar.
    category        TEXT        NOT NULL
                    CHECK (category IN ('moda', 'guzellik', 'ev-yasam', 'ogrenci', 'genel')),
    -- Ayri editoryal gorsel gelene kadar NULL; okuma sirasinda temsilci urun
    -- gorseline, o da yoksa yer tutucuya dusulur. Yalnizca https.
    hero_image_url  TEXT        CHECK (hero_image_url IS NULL
                                       OR (hero_image_url ~ '^https://'
                                           AND char_length(hero_image_url) <= 2048)),
    status          TEXT        NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'published', 'archived')),
    featured        BOOLEAN     NOT NULL DEFAULT FALSE,
    trend_type      TEXT        NOT NULL DEFAULT 'evergreen'
                    CHECK (trend_type IN ('evergreen', 'seasonal', 'campaign')),
    sort_order      INTEGER     NOT NULL DEFAULT 0,
    -- Yayin penceresi. NULL = sinirsiz. Pencere disindaki trend "Su An Trend"
    -- bolumunde cikmaz; /trendler'de ve adresinde erisilebilir kalir.
    active_from     TIMESTAMPTZ,
    active_until    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT trend_slug_uniq UNIQUE (slug),
    CONSTRAINT trend_slug_shape CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
                                       AND char_length(slug) <= 80),
    CONSTRAINT trend_active_window CHECK (active_from IS NULL OR active_until IS NULL
                                          OR active_from < active_until)
);

-- 0156 (karar 0318): yüklenen editoryal kapak, odak noktası ve kaynak/hak kaydı (hepsi boş olabilir).
-- Kısıtlar (trend_hero_*_check) tam metin: migrations/0156_trend_cover_provenance.sql.
ALTER TABLE trend
    ADD COLUMN IF NOT EXISTS hero_media_key    TEXT,
    ADD COLUMN IF NOT EXISTS hero_media_width  INTEGER,
    ADD COLUMN IF NOT EXISTS hero_focal_x      REAL,
    ADD COLUMN IF NOT EXISTS hero_focal_y      REAL,
    ADD COLUMN IF NOT EXISTS hero_source_kind  TEXT,
    ADD COLUMN IF NOT EXISTS hero_source_note  TEXT,
    ADD COLUMN IF NOT EXISTS hero_license_ref  TEXT,
    ADD COLUMN IF NOT EXISTS hero_ai_provider  TEXT,
    ADD COLUMN IF NOT EXISTS hero_ai_model     TEXT;

CREATE INDEX IF NOT EXISTS trend_listing_idx
    ON trend (sort_order, id) WHERE status = 'published';

CREATE TABLE IF NOT EXISTS trend_product (
    trend_id    BIGINT      NOT NULL REFERENCES trend(id) ON DELETE CASCADE,
    product_id  BIGINT      NOT NULL REFERENCES product(id) ON DELETE CASCADE,
    -- Trend icindeki gosterim sirasi (0 = en iyi eslesme).
    sort_order  INTEGER     NOT NULL CHECK (sort_order >= 0),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (trend_id, product_id),
    -- Ayni trendde iki urun ayni siraya oturmaz. ERTELENMIS: curate is'i
    -- siralamayi tek islemde yeniden yazabilsin; kontrol COMMIT'te yapilir.
    CONSTRAINT trend_product_order_uniq UNIQUE (trend_id, sort_order)
        DEFERRABLE INITIALLY DEFERRED
);

-- Ters yon: "bu urun hangi trendlerde?" ve urun silinirken FK taramasi.
CREATE INDEX IF NOT EXISTS trend_product_product_idx ON trend_product (product_id);

COMMENT ON TABLE trend IS
    'Editoryal urun kesfi koleksiyonu (/trendler). Blog degil. Karar 0077.';
COMMENT ON TABLE trend_product IS
    'Trend-urun baglari; curate toplu isi yazar, istek yolu yalnizca okur. Karar 0077.';

-- 0100 (karar 0147): urun baglarinin sahibi. 'auto' = curate yazar (varsayilan,
-- 0077 davranisi); 'manual' = editor yazar, curate bu trendi okumaz/yazmaz.
ALTER TABLE trend
    ADD COLUMN IF NOT EXISTS curation TEXT NOT NULL DEFAULT 'auto'
        CONSTRAINT trend_curation_check CHECK (curation IN ('auto', 'manual'));

-- 0149 (karar 0317, asama 1): trend kategori/tema sistemi. Tam metin: migrations/0149_trend_terms.sql.
-- 0149 — Trendler kategori ve tema sistemi: trend_term, trend_term_link, trend_term_ownership,
--        trend_classification (karar 0317, aşama 1)
--
-- YALNIZCA EKLEME. Yeni tablolar ve bir görünüm; `trend`, `trend_product` ve eski `trend.category`
-- değişmez. Tablolar BOŞ başlar: seed ve geri doldurma sonraki aşamadadır (0150+). Hiçbir kod henüz
-- okumaz ya da yazmaz; eski uygulama davranışı birebir aynıdır (`trend.category` tek gerçektir).
--
-- Model: `trend_term` (kind = category | theme) + `trend_term_link` (rol: kategori için primary |
-- secondary, tema için member). En çok BİR ana kategori kısmi UNIQUE indeksle; rol-kind uyumu bileşik
-- FK ve CHECK ile; slug/HTML kimlik çakışmaları CHECK ve UNIQUE ile (sayfadaki kimlikler:
-- trend-<slug>, trend-sekme-<slug>, trend-tema-<slug>, trend-tema-<slug>-baslik, trend-all).
--
-- Sahiplik: `trend_term_ownership` bir editörün koleksiyonun sınıflandırmasını devraldığının KALICI
-- kaydıdır. Uygulama rolünün (arilla_app) `trend_term_link` üzerindeki her yazma/silmesi aynı işlemde
-- koleksiyonu sahiplenir; geri doldurma ve eski-yazma senkronizasyonu (sonraki aşama) sahiplenilmiş
-- koleksiyona dokunmaz, bu yüzden editörün sildiği ilişki yeniden çalıştırmada geri gelmez. Sahiplik
-- kaydı silinemez/güncellenemez.
--
-- Yetkiler (arilla_app): trend_term SELECT/INSERT + UPDATE yalnız (label, sort_order, is_visible,
-- updated_at), DELETE yok (terim silinmez, gizlenir; slug ve kind değişmez). trend_term_link
-- SELECT/INSERT/DELETE + UPDATE yalnız (role, sort_order, source). trend_term_ownership SELECT/INSERT.
--
-- Geri alma: önce kod; tablolar zararsız kalır ve eski kod onlara bakmaz. Veri hiçbir geri almada
-- silinmez. (İsteğe bağlı şema geri alma: DROP VIEW trend_classification; DROP TABLE
-- trend_term_ownership, trend_term_link, trend_term — başka hiçbir şey bunlara bağlı değil.)

CREATE TABLE IF NOT EXISTS trend_term (
    id          BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind        TEXT        NOT NULL,
    slug        TEXT        NOT NULL,
    label       TEXT        NOT NULL,
    sort_order  INTEGER     NOT NULL DEFAULT 0,
    is_visible  BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT trend_term_kind_check CHECK (kind IN ('category', 'theme')),
    -- Tüm terimlerde tekil: kategori ile tema aynı slug'ı (aynı çapayı) paylaşamaz.
    CONSTRAINT trend_term_slug_uniq UNIQUE (slug),
    -- Bileşik FK hedefi: ilişki satırındaki kind, terimin kind'ı ile aynı olmak zorunda.
    CONSTRAINT trend_term_id_kind_uniq UNIQUE (id, kind),
    CONSTRAINT trend_term_slug_shape CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
                                            AND char_length(slug) <= 60),
    CONSTRAINT trend_term_label_shape CHECK (char_length(label) BETWEEN 1 AND 60
                                             AND label = btrim(label)),
    CONSTRAINT trend_term_sort_order_check CHECK (sort_order >= 0),
    -- Ayrılmış çapalar (eski bölüm bağlantıları ve sabit kimlikler).
    CONSTRAINT trend_term_slug_reserved CHECK (slug NOT IN
        ('featured', 'all', 'now', 'seasonal', 'moda', 'guzellik', 'genel')),
    -- Kategori kimlikleri (`trend-<slug>`, `trend-sekme-<slug>`) tema kimlikleriyle (`trend-tema-…`)
    -- çakışmasın; `ogrenci` yalnız tema slug'ıdır (#trend-tema-ogrenci bugünkü canlı kimliktir).
    CONSTRAINT trend_term_category_slug_ids CHECK (
        kind <> 'category'
        OR (slug <> 'ogrenci' AND slug NOT LIKE 'tema-%' AND slug NOT LIKE 'sekme-%')),
    -- Tema başlık kimliği (`trend-tema-<slug>-baslik`) başka temanın bölüm kimliğiyle çakışmasın.
    CONSTRAINT trend_term_theme_slug_ids CHECK (kind <> 'theme' OR slug NOT LIKE '%-baslik')
);

-- Sekme/şerit sırası: önce kind, sonra sort_order, eşitlikte id (deterministik).
CREATE INDEX IF NOT EXISTS trend_term_order_idx ON trend_term (kind, sort_order, id);

CREATE TABLE IF NOT EXISTS trend_term_link (
    trend_id    BIGINT      NOT NULL REFERENCES trend(id) ON DELETE CASCADE,
    term_id     BIGINT      NOT NULL,
    kind        TEXT        NOT NULL,
    role        TEXT        NOT NULL,
    -- Koleksiyonun kendi ilişkileri arasındaki gösterim sırası (ikincil kategoriler, temalar).
    sort_order  INTEGER     NOT NULL DEFAULT 0,
    -- 'migration' = geri doldurma, 'legacy_sync' = eski yönetim yazmasının yansıması (sonraki aşama),
    -- 'editor' = yönetim panelinden elle.
    source      TEXT        NOT NULL DEFAULT 'editor',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (trend_id, term_id),
    -- Terim silinemez (RESTRICT); kind terimle tutarlı olmak zorunda.
    CONSTRAINT trend_term_link_term_fk FOREIGN KEY (term_id, kind)
        REFERENCES trend_term (id, kind) ON DELETE RESTRICT,
    CONSTRAINT trend_term_link_role_check CHECK (
        (kind = 'category' AND role IN ('primary', 'secondary'))
        OR (kind = 'theme' AND role = 'member')),
    CONSTRAINT trend_term_link_sort_order_check CHECK (sort_order >= 0),
    CONSTRAINT trend_term_link_source_check CHECK (source IN ('editor', 'migration', 'legacy_sync'))
);

-- Bir koleksiyonun en çok bir ana kategorisi; ana kategori isteğe bağlı.
CREATE UNIQUE INDEX IF NOT EXISTS trend_term_link_one_primary_idx
    ON trend_term_link (trend_id) WHERE role = 'primary';
-- Ters yön: "bu terimdeki koleksiyonlar" ve terim silinirken FK taraması.
CREATE INDEX IF NOT EXISTS trend_term_link_term_idx ON trend_term_link (term_id, trend_id);

CREATE TABLE IF NOT EXISTS trend_term_ownership (
    trend_id    BIGINT      PRIMARY KEY REFERENCES trend(id) ON DELETE CASCADE,
    owned_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Uygulama rolünün ilişki yazması/silmesi koleksiyonu kalıcı olarak sahiplenir. Migration'lar ve
-- geri doldurma sahip rolle çalışır ve sahiplenmez. Koleksiyon silinirken (CASCADE) sahiplenilmez.
CREATE OR REPLACE FUNCTION trend_term_link_claim_ownership() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    tid BIGINT;
BEGIN
    IF TG_OP = 'DELETE' THEN
        tid := OLD.trend_id;
    ELSE
        tid := NEW.trend_id;
    END IF;
    IF current_user = 'arilla_app' AND EXISTS (SELECT 1 FROM trend WHERE id = tid) THEN
        INSERT INTO trend_term_ownership (trend_id) VALUES (tid) ON CONFLICT (trend_id) DO NOTHING;
    END IF;
    RETURN NULL;
END
$$;

DROP TRIGGER IF EXISTS trend_term_link_claim_ownership ON trend_term_link;
CREATE TRIGGER trend_term_link_claim_ownership
    AFTER INSERT OR UPDATE OR DELETE ON trend_term_link
    FOR EACH ROW EXECUTE FUNCTION trend_term_link_claim_ownership();

-- "Ana kategorisi yok ama ikincili var" ile "tamamen kategorisiz" ayrı durumlardır.
CREATE OR REPLACE VIEW trend_classification AS
SELECT t.id AS trend_id,
       CASE
           WHEN count(*) FILTER (WHERE l.role = 'primary') > 0 THEN 'primary'
           WHEN count(*) FILTER (WHERE l.role = 'secondary') > 0 THEN 'secondary_only'
           ELSE 'uncategorized'
       END AS category_state,
       (count(*) FILTER (WHERE l.role = 'secondary'))::int AS secondary_count,
       (count(*) FILTER (WHERE l.role = 'member'))::int AS theme_count,
       (o.trend_id IS NOT NULL) AS editor_owned
  FROM trend t
  LEFT JOIN trend_term_link l ON l.trend_id = t.id
  LEFT JOIN trend_term_ownership o ON o.trend_id = t.id
 GROUP BY t.id, o.trend_id;

COMMENT ON TABLE trend_term IS
    'Trendler kategori/tema terimi (kind). Silinmez, gizlenir; slug/kind değişmez. Karar 0317.';
COMMENT ON TABLE trend_term_link IS
    'Koleksiyon-terim ilişkisi: en çok bir primary kategori; secondary kategoriler; member temalar. Karar 0317.';
COMMENT ON TABLE trend_term_ownership IS
    'Editörün devrettiği koleksiyonlar; geri doldurma/senkronizasyon bunlara dokunmaz. Kalıcı. Karar 0317.';
COMMENT ON VIEW trend_classification IS
    'category_state: primary | secondary_only | uncategorized. Karar 0317.';

-- Yetkiler: varsayılan yetkiler (0010) tabloya tam DML verir; burada daraltılır.
REVOKE UPDATE, DELETE, TRUNCATE ON trend_term FROM arilla_app;
GRANT UPDATE (label, sort_order, is_visible, updated_at) ON trend_term TO arilla_app;

REVOKE UPDATE, TRUNCATE ON trend_term_link FROM arilla_app;
GRANT UPDATE (role, sort_order, source) ON trend_term_link TO arilla_app;

REVOKE UPDATE, DELETE, TRUNCATE ON trend_term_ownership FROM arilla_app;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON trend_classification FROM arilla_app;

-- 0150 (karar 0317, F1): eski yazmanin yeni iliskilere yansimasi. Tam metin: migrations/0150_trend_term_legacy_sync.sql.
-- 0150 — Trendler: eski `trend.category` / `trend_type` yazmalarının yeni ilişkilere yansıması
--        (karar 0317, F1)
--
-- YALNIZCA EKLEME. İki fonksiyon ve `trend` üzerinde iki tetikleyici; hiçbir tablo/kolon değişmez.
-- Eski yönetim ekranı F1–F2 boyunca yalnız `trend.category` ve `trend_type` yazar; bu tetikleyici o
-- yazmayı AYNI İŞLEMDE (AFTER ROW) `trend_term_link`'e yansıtır: işlem geri alınırsa ilişkiler de geri
-- alınır, eşzamanlı yazmalar `trend` satır kilidiyle sıralanır.
--
-- Eşleme (tek yer: `trend_term_legacy_desired`): moda → Moda & Aksesuar, guzellik → Güzellik & Kişisel
-- Bakım, ev-yasam → Ev & Yaşam (ana kategori); ogrenci → "ogrenci" teması (ana kategori YOK);
-- genel → hiçbiri; trend_type <> 'evergreen' → "sezonluk" teması. İkincil kategori ve yeni kategoriler
-- ASLA yazılmaz. Yalnızca `source IN ('migration','legacy_sync')` satırları yönetilir; `editor`
-- satırlarına ve SAHİPLENİLMİŞ koleksiyonlara (trend_term_ownership) dokunulmaz.
--
-- NEDEN SECURITY DEFINER (ADR 0021 kalıbı; kayıt: docs/decisions/0317 "SECURITY DEFINER istisnası"):
-- `trend_term_link` üzerindeki arilla_app yazması koleksiyonu sahiplenir (0149 tetikleyicisi
-- `current_user = 'arilla_app'` ister). Senkronizasyon, eski admin yazmasının `arilla_app` ile
-- gelmesine rağmen SAHİPLENME ÜRETMEMELİ; bu yüzden tetikleyici fonksiyonu sahip rolle (migration'ı
-- çalıştıran rol) koşar. Sertleştirme: search_path sabit, EXECUTE PUBLIC'ten alınır (arilla_app
-- dahil kimse doğrudan çağıramaz), gövde sabit SQL. `arilla_app` yetkileri daraltılırsa bu yol ses
-- çıkarmadan çalışmaya devam eder; kontrol listesi 0021'deki ile aynıdır ve `db:verify` yürütülür.
--
-- Hata davranışı: senkronizasyon hatası eski yazmayı da DÜŞÜRÜR (sessiz sapma olmaz). Beklenen hata
-- yolu yok (eksik terim = yazılacak ilişki yok; ana kategori çakışması ON CONFLICT DO NOTHING).
--
-- Geri alma: önce kod; tetikleyiciler zararsız kalır. İsteğe bağlı: DROP TRIGGER trend_term_sync_ins,
-- trend_term_sync_upd ON trend; DROP FUNCTION trend_term_sync_trigger(), trend_term_sync_legacy(bigint,
-- text), trend_term_legacy_desired(text, text) — veri (trend_term_link) silinmez.

CREATE OR REPLACE FUNCTION trend_term_legacy_desired(p_category TEXT, p_trend_type TEXT)
RETURNS TABLE (term_id BIGINT, kind TEXT, role TEXT)
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
    SELECT t.id, t.kind, 'primary'::text
      FROM trend_term t
     WHERE t.kind = 'category'
       AND t.slug = CASE p_category
                        WHEN 'moda' THEN 'moda-aksesuar'
                        WHEN 'guzellik' THEN 'guzellik-kisisel-bakim'
                        WHEN 'ev-yasam' THEN 'ev-yasam'
                    END
    UNION ALL
    SELECT t.id, t.kind, 'member'::text
      FROM trend_term t
     WHERE t.kind = 'theme' AND t.slug = 'ogrenci' AND p_category = 'ogrenci'
    UNION ALL
    SELECT t.id, t.kind, 'member'::text
      FROM trend_term t
     WHERE t.kind = 'theme' AND t.slug = 'sezonluk' AND p_trend_type <> 'evergreen'
$$;

CREATE OR REPLACE FUNCTION trend_term_sync_legacy(p_trend_id BIGINT, p_source TEXT) RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_category   TEXT;
    v_trend_type TEXT;
BEGIN
    IF p_source NOT IN ('migration', 'legacy_sync') THEN
        RAISE EXCEPTION 'trend_term_sync_legacy: gecersiz kaynak %', p_source;
    END IF;
    SELECT category, trend_type INTO v_category, v_trend_type FROM trend WHERE id = p_trend_id;
    IF NOT FOUND THEN
        RETURN;
    END IF;
    -- Editör devrettiyse (kalıcı kayıt) hiçbir şey yazılmaz ve silinmez.
    IF EXISTS (SELECT 1 FROM trend_term_ownership WHERE trend_id = p_trend_id) THEN
        RETURN;
    END IF;
    DELETE FROM trend_term_link l
     WHERE l.trend_id = p_trend_id
       AND l.source IN ('migration', 'legacy_sync')
       AND NOT EXISTS (SELECT 1
                         FROM trend_term_legacy_desired(v_category, v_trend_type) d
                        WHERE d.term_id = l.term_id AND d.role = l.role);
    INSERT INTO trend_term_link (trend_id, term_id, kind, role, source)
    SELECT p_trend_id, d.term_id, d.kind, d.role, p_source
      FROM trend_term_legacy_desired(v_category, v_trend_type) d
    ON CONFLICT DO NOTHING;
END
$$;

CREATE OR REPLACE FUNCTION trend_term_sync_trigger() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    PERFORM trend_term_sync_legacy(NEW.id, 'legacy_sync');
    RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION trend_term_legacy_desired(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION trend_term_sync_legacy(bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION trend_term_sync_trigger() FROM PUBLIC;

DROP TRIGGER IF EXISTS trend_term_sync_ins ON trend;
CREATE TRIGGER trend_term_sync_ins
    AFTER INSERT ON trend
    FOR EACH ROW EXECUTE FUNCTION trend_term_sync_trigger();

DROP TRIGGER IF EXISTS trend_term_sync_upd ON trend;
CREATE TRIGGER trend_term_sync_upd
    AFTER UPDATE OF category, trend_type ON trend
    FOR EACH ROW
    WHEN (OLD.category IS DISTINCT FROM NEW.category OR OLD.trend_type IS DISTINCT FROM NEW.trend_type)
    EXECUTE FUNCTION trend_term_sync_trigger();

-- 0151 (karar 0317, F1): 12 kategori + 2 tema tohumu ve deterministik geri doldurma (VERI migration'i,
-- sema degil): migrations/0151_trend_term_seed_backfill.sql.

-- 0152 (karar 0317): tema tekilleştirme önceliği. Tam metin: migrations/0152_trend_term_dedupe_rank.sql.
-- sort_order sayfa sırasıdır; dedupe_rank (küçük = yüksek öncelik; eşitlikte sort_order, id) bağımsızdır.
ALTER TABLE trend_term
    ADD COLUMN IF NOT EXISTS dedupe_rank INTEGER NOT NULL DEFAULT 100
        CONSTRAINT trend_term_dedupe_rank_check CHECK (dedupe_rank >= 0);
GRANT UPDATE (dedupe_rank) ON trend_term TO arilla_app;
-- 0153 (karar 0317): başlangıç verisi ogrenci=10 (VERI migration'ı): migrations/0153_trend_term_dedupe_rank_seed.sql.

-- 0154 (karar 0317): tema açıklaması. Tam metin: migrations/0154_trend_term_description.sql.
-- NULL = yok; boş metin saklanmaz (1–200 karakter, kırpılmış).
ALTER TABLE trend_term
    ADD COLUMN IF NOT EXISTS description TEXT
        CONSTRAINT trend_term_description_check
        CHECK (description IS NULL
               OR (char_length(description) BETWEEN 1 AND 200 AND description = btrim(description)));
GRANT UPDATE (description) ON trend_term TO arilla_app;
-- 0155 (karar 0317): Sezonluk/Öğrenci açıklamaları (VERİ migration'ı; editörü ezmez): migrations/0155_trend_term_description_seed.sql.

-- 0057 (karar 0078): sohbet gorsel eki. Tam metin: migrations/0057_chat_attachment.sql.
CREATE TABLE IF NOT EXISTS chat_attachment (
    id               UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
    conversation_id  UUID        NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
    user_id          BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    mime_type        TEXT        NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png')),
    data             BYTEA       NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 524288),
    width            INTEGER     NOT NULL CHECK (width BETWEEN 1 AND 4096),
    height           INTEGER     NOT NULL CHECK (height BETWEEN 1 AND 4096),
    sha256           TEXT        NOT NULL CHECK (char_length(sha256) = 64),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_attachment_conversation_idx
    ON chat_attachment (conversation_id);

REVOKE UPDATE ON chat_attachment FROM arilla_app;

-- 0058 (karar 0079): sohbet geri bildirimi ayrintilari. Tam metin: migrations/0058_chat_feedback_details.sql.
ALTER TABLE chat_result_feedback
    ADD COLUMN IF NOT EXISTS reasons       TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS comment       TEXT,
    ADD COLUMN IF NOT EXISTS model_version TEXT;
-- CHECK: reasons izinli kodlar (<=3), comment 1..500, olumlu oyda reasons bos ve comment NULL.
CREATE INDEX IF NOT EXISTS chat_result_feedback_created_idx
    ON chat_result_feedback (created_at DESC);
CREATE INDEX IF NOT EXISTS chat_result_feedback_helpful_created_idx
    ON chat_result_feedback (helpful, created_at DESC);

-- 0116 (karar 0202): degerlendirme metni icin AYRI oy; chat_result_feedback degismez.
-- Tam metin: migrations/0116_chat_explanation_feedback.sql.
CREATE TABLE IF NOT EXISTS chat_explanation_feedback (
    message_id       BIGINT      PRIMARY KEY REFERENCES chat_message(id) ON DELETE CASCADE,
    conversation_id  UUID        NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
    helpful          BOOLEAN     NOT NULL,
    reasons          TEXT[]      NOT NULL DEFAULT '{}',
    comment          TEXT,
    model_version    TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- CHECK: reasons izinli kodlar (<=3), comment 1..500, olumlu oyda reasons bos ve comment NULL.
CREATE INDEX IF NOT EXISTS chat_explanation_feedback_conversation_idx
    ON chat_explanation_feedback (conversation_id);
CREATE INDEX IF NOT EXISTS chat_explanation_feedback_helpful_created_idx
    ON chat_explanation_feedback (helpful, created_at DESC);


-- ---------------------------------------------------------------------------
-- AI DEGERLENDIRME VE HATA VERI SETI — 0060 (docs/decisions/0096)
-- dataset_snapshot / ai_eval_run / ai_eval_case degistirilemez (SELECT+INSERT);
-- ai_error_event: UPDATE yok, DELETE 180 gun saklama icin acik.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS dataset_snapshot (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dataset         TEXT        NOT NULL
                    CHECK (dataset IN ('matching','search','intent','image')),
    version         TEXT        NOT NULL CHECK (version ~ '^[A-Za-z0-9._-]{1,40}$'),
    content_sha256  TEXT        NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
    verified_count  INTEGER     NOT NULL CHECK (verified_count >= 0),
    candidate_count INTEGER     NOT NULL DEFAULT 0 CHECK (candidate_count >= 0),
    code_ref        TEXT        CHECK (code_ref IS NULL OR code_ref ~ '^[0-9a-f]{7,64}$'),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT dataset_snapshot_content_uniq UNIQUE (dataset, content_sha256)
);

CREATE TABLE IF NOT EXISTS ai_eval_run (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    snapshot_id       BIGINT      NOT NULL REFERENCES dataset_snapshot(id),
    component         TEXT        NOT NULL
                      CHECK (component IN ('gemini_intent','jina_image','matching','search')),
    algorithm_version TEXT        NOT NULL CHECK (char_length(algorithm_version) BETWEEN 1 AND 80),
    model_version     TEXT        CHECK (model_version IS NULL OR char_length(model_version) <= 80),
    trigger           TEXT        NOT NULL DEFAULT 'manual' CHECK (trigger IN ('manual','ci','cron')),
    -- TRUE = gercek saglayici cagrisi yapildi (maliyet api_usage'ta).
    live              BOOLEAN     NOT NULL DEFAULT FALSE,
    job_run_id        BIGINT      REFERENCES job_run(id) ON DELETE SET NULL,
    baseline_run_id   BIGINT      REFERENCES ai_eval_run(id),
    regressed         BOOLEAN,
    metrics           JSONB       NOT NULL
                      CHECK (jsonb_typeof(metrics) = 'object' AND pg_column_size(metrics) <= 4096),
    api_calls         INTEGER     NOT NULL DEFAULT 0 CHECK (api_calls >= 0),
    cost_micros       BIGINT      NOT NULL DEFAULT 0 CHECK (cost_micros >= 0),
    latency_p50_ms    INTEGER     CHECK (latency_p50_ms IS NULL OR latency_p50_ms >= 0),
    latency_p95_ms    INTEGER     CHECK (latency_p95_ms IS NULL OR latency_p95_ms >= 0),
    duration_ms       INTEGER     CHECK (duration_ms IS NULL OR duration_ms >= 0),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Cevrimdisi kosu para harcamaz.
    CONSTRAINT ai_eval_run_offline_free CHECK (live OR (api_calls = 0 AND cost_micros = 0))
);
CREATE INDEX IF NOT EXISTS ai_eval_run_component_idx ON ai_eval_run (component, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_eval_run_snapshot_idx ON ai_eval_run (snapshot_id);

CREATE TABLE IF NOT EXISTS ai_eval_case (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id        BIGINT      NOT NULL REFERENCES ai_eval_run(id) ON DELETE CASCADE,
    -- Fixture metninin SHA-256 oneki; metnin kendisi tutulmaz.
    case_key      TEXT        NOT NULL CHECK (case_key ~ '^[0-9a-f]{16,64}$'),
    outcome       TEXT        NOT NULL CHECK (outcome IN ('pass','fail','error','skipped')),
    -- Kisa sinif adi: 'wrong_action','false_match','zero_result','low_rank', ...
    failure_class TEXT        CHECK (failure_class IS NULL OR failure_class ~ '^[a-z][a-z0-9_]{1,39}$'),
    score         REAL,
    latency_ms    INTEGER     CHECK (latency_ms IS NULL OR latency_ms >= 0),
    detail        JSONB       NOT NULL DEFAULT '{}'::jsonb
                  CHECK (jsonb_typeof(detail) = 'object' AND pg_column_size(detail) <= 1024),
    CONSTRAINT ai_eval_case_uniq UNIQUE (run_id, case_key),
    CONSTRAINT ai_eval_case_failure_class CHECK (outcome IN ('fail','error') OR failure_class IS NULL)
);
CREATE INDEX IF NOT EXISTS ai_eval_case_failed_idx ON ai_eval_case (failure_class)
    WHERE outcome IN ('fail','error');

CREATE TABLE IF NOT EXISTS ai_error_event (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    occurred_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    provider       TEXT        NOT NULL CHECK (provider IN ('gemini','jina','other')),
    -- api_usage.operation ile ayni adlandirma.
    operation      TEXT        NOT NULL CHECK (operation ~ '^[a-z][a-z0-9_]{1,59}$'),
    surface        TEXT        NOT NULL
                   CHECK (surface IN ('chat','search','ingest','enrich','eval')),
    error_class    TEXT        NOT NULL
                   CHECK (error_class IN ('timeout','rate_limited','quota','auth','bad_request',
                          'schema_invalid','safety_blocked','empty_output','server_error',
                          'network','unknown')),
    http_status    SMALLINT    CHECK (http_status IS NULL OR http_status BETWEEN 100 AND 599),
    latency_ms     INTEGER     CHECK (latency_ms IS NULL OR latency_ms >= 0),
    model_version  TEXT        CHECK (model_version IS NULL OR char_length(model_version) <= 80),
    api_usage_id   BIGINT      REFERENCES api_usage(id) ON DELETE SET NULL,
    job_run_id     BIGINT      REFERENCES job_run(id) ON DELETE SET NULL,
    -- Sirsiz kisa ozet (job_run.error_summary ile ayni maskeleme).
    error_summary  TEXT        CHECK (error_summary IS NULL OR char_length(error_summary) <= 300)
);
CREATE INDEX IF NOT EXISTS ai_error_event_provider_idx
    ON ai_error_event (provider, error_class, occurred_at DESC);

REVOKE UPDATE, DELETE, TRUNCATE ON dataset_snapshot FROM arilla_app;
REVOKE UPDATE, DELETE, TRUNCATE ON ai_eval_run      FROM arilla_app;
REVOKE UPDATE, DELETE, TRUNCATE ON ai_eval_case     FROM arilla_app;
REVOKE UPDATE, TRUNCATE          ON ai_error_event  FROM arilla_app;

-- ---------------------------------------------------------------------------
-- VERI ZEKASI — 0064 (docs/decisions/0103). Toplulastirilmis, k-esikli veri seti
-- surumleri; kisi/oturum/sorgu/gorsel YOK. Disa aktarim hukuki bayraga bagli.
-- ---------------------------------------------------------------------------

CREATE TABLE di_dataset_build (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dataset_key       TEXT        NOT NULL
                      CHECK (dataset_key IN ('category_trends','brand_interest_trends',
                                             'price_range_trends','alternative_search_trends')),
    -- '<spec surumu>+<donem baslangici>_<donem sonu>.b<n>' (kodda uretilir).
    version           TEXT        NOT NULL
                      CHECK (version ~ '^[0-9]+\.[0-9]+\.[0-9]+\+[0-9]{8}_[0-9]{8}\.b[0-9]{1,4}$'),
    spec_version      TEXT        NOT NULL CHECK (spec_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
    generator_version TEXT        NOT NULL CHECK (char_length(generator_version) BETWEEN 1 AND 40),
    -- [period_start, period_end) UTC; en fazla 93 gun.
    period_start      DATE        NOT NULL,
    period_end        DATE        NOT NULL,
    status            TEXT        NOT NULL
                      CHECK (status IN ('ready','insufficient_data','blocked','failed')),
    -- 'ready' disindaki durumun sabit nedeni (serbest metin degil).
    status_reason     TEXT        CHECK (status_reason IS NULL OR status_reason ~ '^[a-z][a-z0-9_:]{1,79}$'),
    row_count         INTEGER     NOT NULL DEFAULT 0 CHECK (row_count BETWEEN 0 AND 20000),
    rows              JSONB       NOT NULL DEFAULT '[]'::jsonb
                      CHECK (jsonb_typeof(rows) = 'array' AND pg_column_size(rows) <= 6000000),
    content_sha256    TEXT        CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[0-9a-f]{64}$'),
    source_max_event_at TIMESTAMPTZ,
    lineage           JSONB       NOT NULL DEFAULT '{}'::jsonb
                      CHECK (jsonb_typeof(lineage) = 'object' AND pg_column_size(lineage) <= 16384),
    quality_report    JSONB       NOT NULL DEFAULT '{}'::jsonb
                      CHECK (jsonb_typeof(quality_report) = 'object' AND pg_column_size(quality_report) <= 32768),
    anonymity         JSONB       NOT NULL DEFAULT '{}'::jsonb
                      CHECK (jsonb_typeof(anonymity) = 'object' AND pg_column_size(anonymity) <= 8192),
    -- Teknik kontroller gecti mi. Hukuki kapi disa aktarim anindaki politikadan okunur.
    anonymity_ok      BOOLEAN     NOT NULL DEFAULT FALSE,
    created_by        BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT di_dataset_build_period CHECK (period_end > period_start
                      AND period_end - period_start <= 93),
    CONSTRAINT di_dataset_build_version_uniq UNIQUE (dataset_key, version),
    CONSTRAINT di_dataset_build_ready_shape CHECK (
        (status = 'ready' AND content_sha256 IS NOT NULL AND row_count > 0 AND status_reason IS NULL)
        OR (status <> 'ready' AND status_reason IS NOT NULL AND anonymity_ok = FALSE)
    ),
    CONSTRAINT di_dataset_build_rowcount CHECK (row_count = jsonb_array_length(rows))
);
CREATE INDEX di_dataset_build_key_idx
    ON di_dataset_build (dataset_key, created_at DESC);

CREATE TABLE di_export (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    build_id      BIGINT      NOT NULL REFERENCES di_dataset_build(id),
    requested_by  BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    status        TEXT        NOT NULL DEFAULT 'requested'
                  CHECK (status IN ('requested','completed','failed','cancelled')),
    -- [{name, bytes, sha256}] — dosya ICERIGI saklanmaz, surumden yeniden uretilir.
    manifest      JSONB       NOT NULL DEFAULT '[]'::jsonb
                  CHECK (jsonb_typeof(manifest) = 'array' AND pg_column_size(manifest) <= 8192),
    -- Disa aktarim anindaki dogruluk etiketi ozeti (yeniden uretimi sabitler).
    accuracy_snapshot JSONB   NOT NULL DEFAULT '{}'::jsonb
                  CHECK (jsonb_typeof(accuracy_snapshot) = 'object' AND pg_column_size(accuracy_snapshot) <= 4096),
    error_class   TEXT        CHECK (error_class IS NULL OR error_class ~ '^[a-z][a-z0-9_]{1,39}$'),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at   TIMESTAMPTZ,
    CONSTRAINT di_export_terminal_shape CHECK (
        (status = 'requested' AND finished_at IS NULL)
        OR (status <> 'requested' AND finished_at IS NOT NULL)
    ),
    CONSTRAINT di_export_failed_class CHECK ((status = 'failed') = (error_class IS NOT NULL))
);
CREATE INDEX di_export_build_idx ON di_export (build_id, created_at DESC);
CREATE INDEX di_export_recent_idx ON di_export (created_at DESC);

-- Dogruluk degerlendirmesi: URUN (kategori/marka atamasi) ornegi. Kullanici veya
-- olay icermez; etiketleyici yalnizca katalogdaki atamanin dogru olup olmadigina bakar.
CREATE TABLE di_accuracy_label (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    build_id      BIGINT      NOT NULL REFERENCES di_dataset_build(id),
    product_id    BIGINT      NOT NULL REFERENCES product(id),
    field         TEXT        NOT NULL CHECK (field IN ('category','brand')),
    assigned_value TEXT       NOT NULL CHECK (char_length(assigned_value) BETWEEN 1 AND 120),
    sample_seed   TEXT        NOT NULL CHECK (char_length(sample_seed) BETWEEN 1 AND 64),
    verdict       TEXT        CHECK (verdict IS NULL OR verdict IN ('correct','incorrect','unsure')),
    labeled_by    BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    labeled_at    TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT di_accuracy_label_uniq UNIQUE (build_id, product_id, field),
    CONSTRAINT di_accuracy_label_decided CHECK ((verdict IS NULL) = (labeled_at IS NULL))
);
CREATE INDEX di_accuracy_label_build_idx ON di_accuracy_label (build_id);

-- ===========================================================================
-- KATALOG VE BESLEME MODELI (0065, karar 0111)
-- offer / offer_variant / ingest_run'a eklenen kolonlar yukarida, tablolarin
-- kendi tanimlarinda. APPEND-ONLY: identity_observation, match_decision_log
-- (arilla_app UPDATE/DELETE/TRUNCATE yapamaz).
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- PAZARYERI SATICISI
-- ---------------------------------------------------------------------------
-- Pazaryerindeki magaza (or. AliExpress store). Merchant kanal/program, seller
-- o kanalda satan magazadir. Ad kimlik degildir; degisebilir.
CREATE TABLE seller (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    merchant_id     BIGINT      NOT NULL REFERENCES merchant(id),
    external_id     TEXT        NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 200),
    name            TEXT        CHECK (name IS NULL OR char_length(name) <= 300),
    url             TEXT        CHECK (url IS NULL OR char_length(url) <= 2048),
    is_active       BOOLEAN     NOT NULL DEFAULT TRUE,
    first_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT seller_merchant_external_uniq UNIQUE (merchant_id, external_id)
);

-- ---------------------------------------------------------------------------
-- KANONIK VARYANT
-- ---------------------------------------------------------------------------
-- product renk duzeyinde kanoniktir (karar 0005). canonical_variant, ayni
-- urunun beden/kapasite/hacim gibi TICARI varyantidir; farkli saticilarin ayni
-- varyanti (ayni beden, ayni kapasite) burada bulusur.
-- option_key: normalize, anahtara gore sirali "eksen=deger" listesi
-- ("beden=42", "kapasite=256gb;renk=siyah"). Tek varyantli urun: ''.
CREATE TABLE canonical_variant (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id      BIGINT      NOT NULL REFERENCES product(id),
    option_key      TEXT        NOT NULL CHECK (char_length(option_key) <= 500),
    options         JSONB       NOT NULL DEFAULT '{}'::jsonb
                    CHECK (jsonb_typeof(options) = 'object'),
    -- GS1 kontrol basamagi dogrulanmis, 14 haneye tamamlanmis barkod.
    gtin            TEXT        CHECK (gtin IS NULL OR gtin ~ '^[0-9]{14}$'),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT canonical_variant_option_uniq UNIQUE (product_id, option_key)
);

-- ---------------------------------------------------------------------------
-- BESLEME KAYNAGI, SURUM, IMLEC
-- ---------------------------------------------------------------------------
-- Bir affiliate aginin (ya da dogrudan magazanin) tek bir beslemesi.
-- Kesifle OTOMATIK kaydedilir ama 'discovered' durumunda kalir: merchant'a
-- baglanip yonetici tarafindan etkinlestirilmeden senkronize edilmez.
-- Kimlik bilgisi (token, imzali URL parametresi) BURADA TUTULMAZ:
-- source_url_redacted yalnizca gosterim icindir, gercek indirme adresi
-- senkronizasyon aninda ag API'sinden yeniden cozulur.
CREATE TABLE feed_source (
    id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    network              TEXT        NOT NULL CHECK (network ~ '^[a-z0-9_]{2,40}$'),
    -- Agin kendi besleme kimligi (or. "<program_id>:<feed_adi>"); (network, external_id) benzersiz.
    external_id          TEXT        NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 300),
    merchant_id          BIGINT      REFERENCES merchant(id),
    program_external_id  TEXT        CHECK (program_external_id IS NULL OR char_length(program_external_id) <= 100),
    program_name         TEXT        CHECK (program_name IS NULL OR char_length(program_name) <= 300),
    name                 TEXT        CHECK (name IS NULL OR char_length(name) <= 300),
    format               TEXT        CHECK (format IN ('xml', 'csv', 'json', 'ndjson')),
    compression          TEXT        CHECK (compression IN ('none', 'gzip', 'zip')),
    source_url_redacted  TEXT        CHECK (source_url_redacted IS NULL OR char_length(source_url_redacted) <= 2048),
    status               TEXT        NOT NULL DEFAULT 'discovered'
                         CHECK (status IN ('discovered', 'active', 'paused', 'disabled', 'gone')),
    -- 'snapshot': her kosu tam dosya, fark hesaplanir. 'delta': kaynak artimli veri/imlec destekliyor.
    sync_mode            TEXT        NOT NULL DEFAULT 'snapshot' CHECK (sync_mode IN ('snapshot', 'delta')),
    -- Kaynagin destekledigi artimli imlec (or. son degisim zamani). Kaynak desteklemiyorsa NULL.
    sync_cursor          JSONB       CHECK (sync_cursor IS NULL OR jsonb_typeof(sync_cursor) = 'object'),
    market               CHAR(2)     CHECK (market IS NULL OR market ~ '^[A-Z]{2}$'),
    currency             CHAR(3)     CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
    -- Alan esleme ve tasima ayarlari (feed_config.mapping ile ayni bicim). Sir icermez.
    config               JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(config) = 'object'),
    -- Gozlenen alan kumesinin ozeti; degisirse sema degisikligi algilanir.
    schema_fingerprint   TEXT        CHECK (schema_fingerprint IS NULL OR schema_fingerprint ~ '^[0-9a-f]{64}$'),
    schema_fields        JSONB       CHECK (schema_fields IS NULL OR jsonb_typeof(schema_fields) = 'array'),
    schema_changed_at    TIMESTAMPTZ,
    -- Kaynagin ilan ettigi son guncelleme (varsa); gereksiz indirmeyi onler.
    source_updated_at    TIMESTAMPTZ,
    discovered_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_discovery_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_success_at      TIMESTAMPTZ,
    last_error_at        TIMESTAMPTZ,
    last_error_code      TEXT        CHECK (last_error_code IS NULL OR last_error_code ~ '^[a-z0-9_]{2,60}$'),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT feed_source_network_external_uniq UNIQUE (network, external_id),
    -- Etkin besleme bir merchant'a bagli olmak zorunda.
    CONSTRAINT feed_source_active_has_merchant CHECK (status <> 'active' OR merchant_id IS NOT NULL)
);
CREATE INDEX feed_source_merchant_idx ON feed_source (merchant_id) WHERE merchant_id IS NOT NULL;
CREATE INDEX feed_source_status_idx ON feed_source (status, network);

-- Indirilen dosyanin surumu. Ayni icerik (sha256) ikinci kez islenmez.
CREATE TABLE source_snapshot (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    feed_source_id     BIGINT      NOT NULL REFERENCES feed_source(id),
    kind               TEXT        NOT NULL DEFAULT 'full' CHECK (kind IN ('full', 'delta')),
    status             TEXT        NOT NULL DEFAULT 'downloading'
                       CHECK (status IN ('downloading', 'downloaded', 'processing', 'complete',
                                         'duplicate', 'rejected', 'failed')),
    sha256             TEXT        CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
    bytes              BIGINT      CHECK (bytes IS NULL OR bytes >= 0),
    record_count       INTEGER     CHECK (record_count IS NULL OR record_count >= 0),
    rejected_count     INTEGER     NOT NULL DEFAULT 0 CHECK (rejected_count >= 0),
    schema_fingerprint TEXT        CHECK (schema_fingerprint IS NULL OR schema_fingerprint ~ '^[0-9a-f]{64}$'),
    -- Yerel ya da nesne deposundaki anahtar (kimlik bilgisi yok).
    storage_key        TEXT        CHECK (storage_key IS NULL OR char_length(storage_key) <= 1024),
    -- Tamlik kapisi gecmediyse neden (or. 'too_few_records', 'truncated', 'error_rate').
    reject_reason      TEXT        CHECK (reject_reason IS NULL OR reject_reason ~ '^[a-z0-9_]{2,60}$'),
    started_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at       TIMESTAMPTZ
);
-- Tekrar indirme tespiti: ayni icerik EN SON tamamlanan surumle ayniysa yeni
-- surum 'duplicate' olur. Benzersiz DEGIL: icerik A -> B -> A donebilir ve
-- ikinci A gercekten islenmelidir (aradaki deaktivasyonlar geri alinir).
CREATE INDEX source_snapshot_sha_idx ON source_snapshot (feed_source_id, sha256);
CREATE INDEX source_snapshot_feed_idx ON source_snapshot (feed_source_id, started_at DESC);

-- ---------------------------------------------------------------------------
-- PARCA KONTROL NOKTASI VE HATA KAYITLARI
-- ---------------------------------------------------------------------------
-- Snapshot'in bagimsiz parcalari. Birlestirme ile 'merged' isareti AYNI
-- islemde yazilir; cokme sonrasi ilk birlestirilmemis parcadan devam edilir.
CREATE TABLE ingest_chunk (
    snapshot_id   BIGINT      NOT NULL REFERENCES source_snapshot(id),
    seq           INTEGER     NOT NULL CHECK (seq >= 0),
    record_start  BIGINT      NOT NULL CHECK (record_start >= 0),
    record_count  INTEGER     NOT NULL CHECK (record_count >= 0),
    sha256        TEXT        NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    status        TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'merged', 'failed')),
    attempts      SMALLINT    NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    last_error    TEXT        CHECK (last_error IS NULL OR char_length(last_error) <= 500),
    merged_at     TIMESTAMPTZ,
    PRIMARY KEY (snapshot_id, seq)
);

-- Kayit duzeyi hata (dead-letter). Kosuyu durdurmaz; kaydedilir, sayilir.
-- payload ham urun verisidir (kisisel veri degil) ve boyutu sinirlidir.
CREATE TABLE ingest_error (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    feed_source_id  BIGINT      REFERENCES feed_source(id),
    snapshot_id     BIGINT      REFERENCES source_snapshot(id),
    run_id          BIGINT      REFERENCES ingest_run(id),
    record_ref      TEXT        CHECK (record_ref IS NULL OR char_length(record_ref) <= 200),
    external_id     TEXT        CHECK (external_id IS NULL OR char_length(external_id) <= 200),
    error_code      TEXT        NOT NULL CHECK (error_code ~ '^[a-z0-9_]{2,60}$'),
    detail          TEXT        CHECK (detail IS NULL OR char_length(detail) <= 1000),
    payload         JSONB       CHECK (payload IS NULL OR pg_column_size(payload) <= 8192),
    status          TEXT        NOT NULL DEFAULT 'open'
                    CHECK (status IN ('open', 'retrying', 'resolved', 'ignored')),
    attempts        SMALLINT    NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_retry_at   TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    resolved_at     TIMESTAMPTZ
);
CREATE INDEX ingest_error_feed_idx ON ingest_error (feed_source_id, created_at DESC);
CREATE INDEX ingest_error_open_idx ON ingest_error (next_retry_at) WHERE status IN ('open', 'retrying');

-- ---------------------------------------------------------------------------
-- URUN KIMLIGI VE ESLESTIRME KARARLARI
-- ---------------------------------------------------------------------------
-- Tanimlayicinin hangi DUZEYI tanimladigi turune baglidir (V4.1 §5.4):
--   gtin       -> canonical_variant (her ticari varyantin kendi barkodu)
--   mpn        -> product (marka zorunlu; marka cozulmeden MPN kimlik degildir)
--   model_hint -> yalnizca aday uretimi; BENZERSIZ DEGIL, otomatik birlestirmez
-- Celiski (ayni GTIN farkli marka/kategori/varyant) -> status='conflict':
-- otomatik birlestirme durur, mevcut baglar korunur, yeniler incelemeye duser.
CREATE TABLE product_identity (
    id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind                  TEXT        NOT NULL CHECK (kind IN ('gtin', 'mpn', 'model_hint')),
    value_norm            TEXT        NOT NULL CHECK (char_length(value_norm) BETWEEN 1 AND 100),
    brand_id              BIGINT      REFERENCES brand(id),
    target_level          TEXT        NOT NULL CHECK (target_level IN ('variant', 'product')),
    canonical_variant_id  BIGINT      REFERENCES canonical_variant(id),
    product_id            BIGINT      REFERENCES product(id),
    status                TEXT        NOT NULL DEFAULT 'active'
                          CHECK (status IN ('active', 'conflict', 'restricted', 'retired')),
    source_count          INTEGER     NOT NULL DEFAULT 1 CHECK (source_count >= 0),
    first_seen_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT product_identity_target CHECK (
        (target_level = 'variant' AND canonical_variant_id IS NOT NULL)
        OR (target_level = 'product' AND product_id IS NOT NULL)
    ),
    CONSTRAINT product_identity_gtin_shape CHECK (
        kind <> 'gtin' OR (target_level = 'variant' AND value_norm ~ '^[0-9]{14}$')
    ),
    CONSTRAINT product_identity_mpn_brand CHECK (kind <> 'mpn' OR brand_id IS NOT NULL)
);
CREATE UNIQUE INDEX product_identity_gtin_active_uniq
    ON product_identity (value_norm) WHERE kind = 'gtin' AND status = 'active';
CREATE UNIQUE INDEX product_identity_mpn_active_uniq
    ON product_identity (brand_id, value_norm) WHERE kind = 'mpn' AND status = 'active';
CREATE INDEX product_identity_lookup_idx ON product_identity (kind, value_norm);
CREATE INDEX product_identity_product_idx ON product_identity (product_id) WHERE product_id IS NOT NULL;

-- APPEND-ONLY kanit: bir kaynak kaydinda gorulen tanimlayici. Celiski tespiti
-- ve source_count buradan turetilir.
CREATE TABLE identity_observation (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    offer_id          BIGINT      NOT NULL REFERENCES offer(id) ON DELETE CASCADE,
    offer_variant_id  BIGINT      REFERENCES offer_variant(id) ON DELETE CASCADE,
    kind              TEXT        NOT NULL CHECK (kind IN ('gtin', 'mpn', 'model_hint')),
    value_raw         TEXT        NOT NULL CHECK (char_length(value_raw) BETWEEN 1 AND 200),
    -- Gecersizse (kontrol basamagi tutmadi, kisitli onek) NULL; kimlik olarak kullanilmaz.
    value_norm        TEXT        CHECK (value_norm IS NULL OR char_length(value_norm) <= 100),
    is_valid          BOOLEAN     NOT NULL,
    snapshot_id       BIGINT      REFERENCES source_snapshot(id),
    observed_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX identity_observation_value_idx ON identity_observation (kind, value_norm)
    WHERE value_norm IS NOT NULL;
CREATE INDEX identity_observation_offer_idx ON identity_observation (offer_id);

-- APPEND-ONLY: offer <-> product baglama/ayirma kararlarinin izi. Yanlis
-- birlestirme bu kayitla geri alinir (yeni satir: 'unlink').
CREATE TABLE match_decision_log (
    id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    offer_id             BIGINT      NOT NULL REFERENCES offer(id) ON DELETE CASCADE,
    product_id           BIGINT      REFERENCES product(id),
    previous_product_id  BIGINT      REFERENCES product(id),
    decision             TEXT        NOT NULL CHECK (decision IN ('link', 'unlink', 'reject', 'hold')),
    -- Kim: otomatik cozumleyici, yonetici, toplu duzeltme.
    actor                TEXT        NOT NULL CHECK (actor IN ('resolver', 'admin', 'backfill')),
    actor_user_id        BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    -- Hangi kanitla: 'gtin', 'mpn', 'manual', 'score' ...
    basis                TEXT        NOT NULL CHECK (basis ~ '^[a-z0-9_]{2,40}$'),
    evidence             JSONB       NOT NULL DEFAULT '{}'::jsonb
                         CHECK (jsonb_typeof(evidence) = 'object' AND pg_column_size(evidence) <= 4096),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT match_decision_link_has_product CHECK (decision <> 'link' OR product_id IS NOT NULL)
);
CREATE INDEX match_decision_log_offer_idx ON match_decision_log (offer_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- DIS KAYNAK KATEGORI REFERANSI (0096, karar 0143): Trendyol agaci. `category` ile
-- KARISMAZ; esleme (external_category_map) bos acilir, siniflandirici okumaz.
-- Tohum verisi 0097'dedir (3.867 satir; semaya dahil degildir).
-- ---------------------------------------------------------------------------
-- Bir ice aktarimin kaydi: hangi ham dosya (sha256), kac kategori. Ayni dosya ikinci kez
-- ice aktarilamaz (UNIQUE); satirlar `import_id` ile geri alinabilir.
CREATE TABLE IF NOT EXISTS external_category_import (
    id              BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source          TEXT        NOT NULL CHECK (source ~ '^[a-z][a-z0-9_]{1,30}$'),
    source_sha256   TEXT        NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
    category_count  INTEGER     NOT NULL CHECK (category_count > 0),
    root_count      INTEGER     CHECK (root_count IS NULL OR root_count > 0),
    max_depth       SMALLINT    CHECK (max_depth IS NULL OR max_depth > 0),
    source_kind     TEXT        NOT NULL DEFAULT 'api' CHECK (source_kind IN ('api', 'sitemap')),
    suspect_count   INTEGER     NOT NULL DEFAULT 0 CHECK (suspect_count >= 0),
    imported_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (source, source_sha256)
);

-- Kaynak kategorisi. Hiyerarsi kaynak kimligiyle korunur: (source, parent_external_id) ayni
-- tablodaki (source, external_id) satirini gosterir (kendi kendine bilesik yabanci anahtar;
-- tek INSERT icinde, ebeveyn ve cocuk birlikte eklenebilir). `retired_at`: sonraki bir
-- ice aktarimda kaynaktan kalkan kategori silinmez, isaretlenir.
CREATE TABLE IF NOT EXISTS external_category (
    source              TEXT        NOT NULL CHECK (source ~ '^[a-z][a-z0-9_]{1,30}$'),
    external_id         BIGINT      NOT NULL,
    parent_external_id  BIGINT,
    name                TEXT        NOT NULL CHECK (btrim(name) <> ''),
    -- 0098 (karar 0144): hierarchy_status = 'unknown' iken depth/is_leaf/path_ids/path_text/parent NULL.
    depth               SMALLINT,
    is_leaf             BOOLEAN,
    path_ids            BIGINT[],
    path_text           TEXT,
    import_id           BIGINT      NOT NULL REFERENCES external_category_import(id),
    retired_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    hierarchy_status    TEXT        NOT NULL DEFAULT 'verified' CHECK (hierarchy_status IN ('verified', 'unknown')),
    name_basis          TEXT        NOT NULL DEFAULT 'source' CHECK (name_basis IN ('source', 'slug')),
    quality             TEXT        NOT NULL DEFAULT 'valid' CHECK (quality IN ('valid', 'suspect')),
    quality_reason      TEXT,
    slug                TEXT,
    source_url          TEXT,
    source_attrs        JSONB       NOT NULL DEFAULT '{}'::jsonb,
    PRIMARY KEY (source, external_id),
    FOREIGN KEY (source, parent_external_id) REFERENCES external_category (source, external_id),
    CONSTRAINT external_category_hierarchy_chk CHECK (
        (hierarchy_status = 'verified'
            AND depth IS NOT NULL AND is_leaf IS NOT NULL AND path_ids IS NOT NULL AND path_text IS NOT NULL
            AND depth > 0 AND cardinality(path_ids) = depth
            AND (depth = 1) = (parent_external_id IS NULL))
        OR
        (hierarchy_status = 'unknown'
            AND depth IS NULL AND is_leaf IS NULL AND path_ids IS NULL AND path_text IS NULL
            AND parent_external_id IS NULL)
    ),
    CONSTRAINT external_category_id_chk CHECK (external_id > 0 OR (external_id = 0 AND quality = 'suspect')),
    CONSTRAINT external_category_quality_chk CHECK (quality = 'valid' OR quality_reason IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS external_category_parent_idx
    ON external_category (source, parent_external_id);
CREATE INDEX IF NOT EXISTS external_category_import_idx ON external_category (import_id);

-- Kaynak kategori -> ManiCepte kategorisi. BOS acilir; siniflandirici okumaz. 'suggested'
-- bir oneridir, 'confirmed' insan onayidir (category_source_map ile ayni durum anlami).
CREATE TABLE IF NOT EXISTS external_category_map (
    source          TEXT        NOT NULL,
    external_id     BIGINT      NOT NULL,
    category_id     BIGINT      NOT NULL REFERENCES category(id),
    status          TEXT        NOT NULL DEFAULT 'suggested'
                    CHECK (status IN ('suggested', 'confirmed', 'rejected')),
    decided_by      TEXT,
    note            TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (source, external_id),
    FOREIGN KEY (source, external_id) REFERENCES external_category (source, external_id)
        ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS external_category_map_category_idx ON external_category_map (category_id);

-- 0098 (karar 0144): supheli kategori yalnizca 'rejected' eslesebilir.
CREATE OR REPLACE FUNCTION external_category_map_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status <> 'rejected' AND EXISTS (
        SELECT 1 FROM external_category e
         WHERE e.source = NEW.source AND e.external_id = NEW.external_id AND e.quality <> 'valid'
    ) THEN
        RAISE EXCEPTION 'external_category_map: supheli kategori eslestirilemez (%/%)',
            NEW.source, NEW.external_id USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER external_category_map_guard
    BEFORE INSERT OR UPDATE ON external_category_map
    FOR EACH ROW EXECUTE FUNCTION external_category_map_guard();

-- Kullanilmayan kategori raporu (salt okunur). 'unmapped': eslesme yok; 'mapped_empty':
-- eslesen ManiCepte kategorisinde urun yok; 'in_use': urun var; 'rejected': elenmis; 'suspect' (0098): supheli kayit.
-- Urun sayimi yalnizca eslesen (az sayida) kategori icin `product_category_idx` uzerinden
-- EXISTS ile yapilir; tum katalog taranmaz.
CREATE OR REPLACE VIEW external_category_usage AS
SELECT ec.source,
       ec.external_id,
       ec.depth,
       ec.is_leaf,
       ec.path_text,
       ec.retired_at,
       m.category_id,
       m.status AS map_status,
       CASE
           WHEN ec.quality <> 'valid' THEN 'suspect'
           WHEN m.external_id IS NULL THEN 'unmapped'
           WHEN m.status = 'rejected' THEN 'rejected'
           WHEN EXISTS (SELECT 1 FROM product p WHERE p.category_id = m.category_id) THEN 'in_use'
           ELSE 'mapped_empty'
       END AS usage,
       ec.quality,
       ec.hierarchy_status,
       ec.name,
       ec.slug
  FROM external_category ec
  LEFT JOIN external_category_map m
    ON m.source = ec.source AND m.external_id = ec.external_id;

-- ---------------------------------------------------------------------------
-- KATEGORI ESLEME VE ARAMA INDEKSI OLAYLARI
-- ---------------------------------------------------------------------------
-- Kaynagin kategori yolu -> bizim kategorimiz. Oneri otomatik, onay yonetici.
CREATE TABLE category_source_map (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    merchant_id   BIGINT      NOT NULL REFERENCES merchant(id),
    source_path   TEXT        NOT NULL CHECK (char_length(source_path) BETWEEN 1 AND 500),
    path_norm     TEXT        NOT NULL CHECK (char_length(path_norm) BETWEEN 1 AND 500),
    category_id   BIGINT      REFERENCES category(id),
    status        TEXT        NOT NULL DEFAULT 'unmapped'
                  CHECK (status IN ('unmapped', 'suggested', 'confirmed', 'rejected')),
    offer_count   INTEGER     NOT NULL DEFAULT 0 CHECK (offer_count >= 0),
    -- 0088 (karar 0133): kural onerisinin guveni ve surumu. 'confirmed'/'rejected' yoneticinindir.
    confidence    SMALLINT    CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 100),
    rule_version  SMALLINT    CHECK (rule_version IS NULL OR rule_version > 0),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT category_source_map_uniq UNIQUE (merchant_id, path_norm),
    CONSTRAINT category_source_map_confirmed CHECK (status <> 'confirmed' OR category_id IS NOT NULL)
);

-- 0088 (karar 0133): urun basina marka/kategori siniflandirma kaniti. Toplu is
-- (services/ingest/classify) yazar; urunde yalniz brand_id/category_id doldurulur.
-- wrote_*: bu is urune o degeri yazdi; sonraki kosu yalniz kendi yazdigini degistirir.
-- 'review' = kategori kararsiz (urun kategorisiz bekler), 'error' = islenemedi.
CREATE TABLE product_classification (
    product_id        BIGINT      PRIMARY KEY REFERENCES product(id) ON DELETE CASCADE,
    rule_version      SMALLINT    NOT NULL CHECK (rule_version > 0),
    state             TEXT        NOT NULL CHECK (state IN ('applied', 'review', 'error')),
    brand_id          BIGINT      REFERENCES brand(id),
    brand_basis       TEXT        NOT NULL
                      CHECK (brand_basis IN ('existing', 'source', 'title', 'none', 'ambiguous')),
    category_id       BIGINT      REFERENCES category(id),
    category_basis    TEXT        NOT NULL
                      CHECK (category_basis IN ('existing', 'source', 'source_title', 'title',
                                                'none', 'conflict', 'low_confidence')),
    confidence        SMALLINT    NOT NULL CHECK (confidence BETWEEN 0 AND 100),
    -- "iPhone ile uyumlu kilif": uyumluluk markasi (brand.name_norm), urunun markasi DEGIL.
    compatible_brands TEXT[]      CHECK (compatible_brands IS NULL OR cardinality(compatible_brands) <= 8),
    wrote_brand       BOOLEAN     NOT NULL DEFAULT FALSE,
    wrote_category    BOOLEAN     NOT NULL DEFAULT FALSE,
    detail            TEXT        CHECK (detail IS NULL OR detail ~ '^[a-z0-9_]{2,60}$'),
    classified_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT product_classification_wrote_brand CHECK (NOT wrote_brand OR brand_basis IN ('source', 'title')),
    CONSTRAINT product_classification_wrote_category
        CHECK (NOT wrote_category OR category_basis IN ('source', 'source_title', 'title'))
);
-- Inceleme kuyrugu ve hata sayimi; 'applied' satirlari (cogunluk) indekse girmez.
CREATE INDEX product_classification_open_idx
    ON product_classification (state, product_id) WHERE state <> 'applied';

-- Kural surumu + kapsam basina kontrol noktasi. Parti + kontrol noktasi ayni islemde
-- yazilir; yeni surum basa doner (yeni satir), eski surumun sayaclari kalir. 'all' tum
-- katalogdur (yonetim paneli bunu okur); 'merchant:<slug>' tek kaynagin urunleridir.
CREATE TABLE product_classification_state (
    rule_version     SMALLINT    NOT NULL CHECK (rule_version > 0),
    scope            TEXT        NOT NULL DEFAULT 'all'
                     CHECK (scope ~ '^(all|merchant:[a-z0-9-]{1,80})$'),
    last_product_id  BIGINT      NOT NULL DEFAULT 0 CHECK (last_product_id >= 0),
    scanned          BIGINT      NOT NULL DEFAULT 0 CHECK (scanned >= 0),
    brand_set        BIGINT      NOT NULL DEFAULT 0 CHECK (brand_set >= 0),
    category_set     BIGINT      NOT NULL DEFAULT 0 CHECK (category_set >= 0),
    review           BIGINT      NOT NULL DEFAULT 0 CHECK (review >= 0),
    errors           BIGINT      NOT NULL DEFAULT 0 CHECK (errors >= 0),
    started_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at     TIMESTAMPTZ,
    PRIMARY KEY (rule_version, scope)
);

-- Dinamik kategori adayi kapsami (0103, karar 0154). BOS acilir: satir yoksa hicbir dal siniflandiriciya
-- acik degildir. `mode = 'apply'` satiri o dalin ALTINDAKI kategorilere dinamik aday secimiyle yazmaya izin
-- verir (yalniz `classify ... --dynamic` ile); denetim izi job_run. Trendyol'dan gelen dugumler icindir.
CREATE TABLE classifier_scope (
    scope_category_id  BIGINT      PRIMARY KEY REFERENCES category(id),
    mode               TEXT        NOT NULL DEFAULT 'off' CHECK (mode IN ('off', 'apply')),
    decided_by         TEXT        NOT NULL CHECK (char_length(btrim(decided_by)) BETWEEN 2 AND 60),
    note               TEXT        CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 200),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Arama indeksi guncelleme olaylari (outbox). Katalog yazimiyla AYNI islemde
-- eklenir; indeksleyici islenmemisleri sirayla tuketir. Bugun arama PostgreSQL
-- uzerinde (indeks kendiliginden guncel); harici arama motoru gelince tuketici eklenir.
-- Karar 0136: bugun TUKETICI YOK, processed_at hep NULL (ariza degil); kayit silinmez,
-- islenmis isaretlenmez. Birikim `pnpm db:health` raporunda.
CREATE TABLE search_outbox (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entity        TEXT        NOT NULL CHECK (entity IN ('product', 'offer')),
    entity_id     BIGINT      NOT NULL,
    op            TEXT        NOT NULL CHECK (op IN ('upsert', 'delete')),
    reason        TEXT        NOT NULL CHECK (reason ~ '^[a-z0-9_]{2,40}$'),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    processed_at  TIMESTAMPTZ
);
-- 0113 (karar 0185, B4): search_outbox_pending_idx kaldirildi (tuketici yok; tum satirlari tasiyordu).
-- Tuketici gelince: CREATE INDEX CONCURRENTLY search_outbox_pending_idx ON search_outbox (id) WHERE processed_at IS NULL;

-- Besleme x offer uyeligi (0066, karar 0112): ayni urun birden fazla beslemede
-- olabilir; offer ancak hicbir etkin/duraklatilmis beslemede kalmayinca ve
-- bekleme suresi dolunca pasiflesir.
CREATE TABLE feed_source_offer (
    feed_source_id    BIGINT      NOT NULL REFERENCES feed_source(id),
    offer_id          BIGINT      NOT NULL REFERENCES offer(id) ON DELETE CASCADE,
    -- Bu beslemenin offer'i en son gordugu surum.
    last_snapshot_id  BIGINT      NOT NULL REFERENCES source_snapshot(id),
    first_seen_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (feed_source_id, offer_id)
);
CREATE INDEX feed_source_offer_offer_idx ON feed_source_offer (offer_id);
-- 0068: HOT guncelleme icin sayfada bos yer.
ALTER TABLE feed_source_offer SET (fillfactor = 70);

-- 0123 (karar 0227): dogrulanamayan fiyatin gece on hesaplamasi. Python `feeds unverified-refresh`
-- artimli yazar; istek yolu birincil anahtarla okur. Yokluk = dogrulanmis. offer/product'a yazilmaz.
CREATE TABLE offer_price_unverified (
    offer_id    BIGINT      PRIMARY KEY REFERENCES offer(id) ON DELETE CASCADE,
    product_id  BIGINT,
    reason      TEXT        NOT NULL CHECK (reason IN ('offer_missing', 'source_stale', 'feed_closed')),
    since       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX offer_price_unverified_product_idx
    ON offer_price_unverified (product_id) WHERE product_id IS NOT NULL;

-- Aktif teklifi olan ve aktif tekliflerinin HICBIRI dogrulanmamis urun (arama adayi suzgeci).
CREATE TABLE product_price_unverified (
    product_id  BIGINT      PRIMARY KEY REFERENCES product(id) ON DELETE CASCADE,
    since       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ===========================================================================
-- BAGIMSIZ FIYAT DOGRULAMA VE DOVIZ KURU (0067, karar 0113)
-- APPEND-ONLY: fx_rate, price_verification (arilla_app UPDATE/DELETE/TRUNCATE yapamaz).
-- ===========================================================================

-- Kur. Kaynagin kendi tarihiyle (`effective_date`) ve cekilme zamaniyla saklanir;
-- gosterim "yaklasik" etiketi, kaynak ve tarihle yapilir. Kur yoksa donusum YOK.
CREATE TABLE fx_rate (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source          TEXT        NOT NULL CHECK (source IN ('tcmb', 'open_er_api')),
    base            CHAR(3)     NOT NULL CHECK (base ~ '^[A-Z]{3}$'),
    quote           CHAR(3)     NOT NULL CHECK (quote ~ '^[A-Z]{3}$'),
    -- 1 birim `base` = `rate` birim `quote` (TCMB "Unit" bolunmus).
    rate            NUMERIC(20, 8) NOT NULL CHECK (rate > 0),
    rate_kind       TEXT        NOT NULL CHECK (rate_kind IN ('forex_selling', 'forex_buying')),
    effective_date  DATE        NOT NULL,
    -- Kaynagin bulten kimligi (or. TCMB "2026/194").
    bulletin        TEXT        CHECK (bulletin IS NULL OR char_length(bulletin) <= 40),
    fetched_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fx_rate_uniq UNIQUE (source, base, quote, rate_kind, effective_date)
);
CREATE INDEX fx_rate_latest_idx ON fx_rate (base, quote, rate_kind, effective_date DESC);

-- 0137 (karar 0255): canli kur (15 dk gecikmeli, saglayici zamanli). APPEND-ONLY.
-- `fx_rate` (TCMB, gunluk) resmi yedek olarak kalir. Tekillik: saglayicinin `effective_at` zamani.
CREATE TABLE fx_rate_live (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source         TEXT        NOT NULL CHECK (source IN ('exchangerate_dev')),
    base           CHAR(3)     NOT NULL CHECK (base ~ '^[A-Z]{3}$'),
    quote          CHAR(3)     NOT NULL CHECK (quote ~ '^[A-Z]{3}$'),
    rate           NUMERIC(20, 8) NOT NULL CHECK (rate > 0),
    effective_at   TIMESTAMPTZ NOT NULL,
    fetched_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    market_session TEXT        CHECK (market_session IS NULL OR market_session ~ '^[a-z_]{2,24}$'),
    is_derived     BOOLEAN     NOT NULL DEFAULT FALSE,
    CONSTRAINT fx_rate_live_uniq UNIQUE (source, base, quote, effective_at)
);
CREATE INDEX fx_rate_live_latest_idx ON fx_rate_live (base, quote, effective_at DESC);

-- Dogrulama sonucu. Besleme fiyatindan AYRI saklanir: kaynak, para birimi,
-- varyant ve satici, zaman, sonuc, kaynak guvenilirligi, kosullar.
-- Izinli dogrulama kaynagi yoksa satir YAZILMAZ (sahte sonuc yok).
CREATE TABLE price_verification (
    id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    offer_id              BIGINT      NOT NULL REFERENCES offer(id) ON DELETE CASCADE,
    offer_variant_id      BIGINT      REFERENCES offer_variant(id) ON DELETE CASCADE,
    seller_id             BIGINT      REFERENCES seller(id),
    -- Saglayici adi (or. 'shopify_product_js').
    provider              TEXT        NOT NULL CHECK (provider ~ '^[a-z0-9_]{2,40}$'),
    source_kind           TEXT        NOT NULL
                          CHECK (source_kind IN ('merchant_storefront', 'merchant_api', 'affiliate_api')),
    -- 0-100: kaynagin fiyat icin guvenilirligi (saglayici tanimlar).
    source_reliability    SMALLINT    NOT NULL CHECK (source_reliability BETWEEN 0 AND 100),
    verified_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- match: besleme fiyatiyla ayni; mismatch: farkli; unavailable: urun/varyant
    -- satista degil ya da bulunamadi; error: kaynak cevap vermedi.
    result                TEXT        NOT NULL CHECK (result IN ('match', 'mismatch', 'unavailable', 'error')),
    currency              CHAR(3)     CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
    observed_price_minor  BIGINT      CHECK (observed_price_minor IS NULL OR observed_price_minor > 0),
    list_price_minor      BIGINT      CHECK (list_price_minor IS NULL OR list_price_minor > 0),
    -- Dogrulama anindaki besleme fiyati (karsilastirma izi).
    feed_price_minor      BIGINT      CHECK (feed_price_minor IS NULL OR feed_price_minor > 0),
    in_stock              BOOLEAN,
    -- Kosullar: kaynak vermiyorsa NULL (bilinmiyor), uydurulmaz.
    shipping_minor        BIGINT      CHECK (shipping_minor IS NULL OR shipping_minor >= 0),
    tax_included          BOOLEAN,
    discount_conditions   JSONB       CHECK (discount_conditions IS NULL OR jsonb_typeof(discount_conditions) = 'object'),
    coupon_conditions     JSONB       CHECK (coupon_conditions IS NULL OR jsonb_typeof(coupon_conditions) = 'object'),
    error_code            TEXT        CHECK (error_code IS NULL OR error_code ~ '^[a-z0-9_]{2,60}$'),
    CONSTRAINT price_verification_observed CHECK (
        result NOT IN ('match', 'mismatch') OR (observed_price_minor IS NOT NULL AND currency IS NOT NULL)
    )
);
CREATE INDEX price_verification_offer_idx ON price_verification (offer_id, verified_at DESC);

-- Kuyruk. TS taraf yalnizca satir ekler (mimari sinir: Python'u cagirmaz);
-- Python iscisi SKIP LOCKED ile alir.
CREATE TABLE price_verification_request (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    offer_id         BIGINT      NOT NULL REFERENCES offer(id) ON DELETE CASCADE,
    reason           TEXT        NOT NULL CHECK (reason IN ('stale', 'viewed', 'manual', 'price_change')),
    priority         SMALLINT    NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 9),
    status           TEXT        NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'running', 'done', 'failed', 'unsupported')),
    attempts         SMALLINT    NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_error       TEXT        CHECK (last_error IS NULL OR last_error ~ '^[a-z0-9_]{2,60}$'),
    verification_id  BIGINT      REFERENCES price_verification(id),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Offer basina tek acik istek.
CREATE UNIQUE INDEX price_verification_request_open_uniq
    ON price_verification_request (offer_id) WHERE status IN ('pending', 'running');
CREATE INDEX price_verification_request_due_idx
    ON price_verification_request (priority DESC, next_attempt_at) WHERE status = 'pending';

-- 0070 (karar 0117): yonetici tarayicisindan katalog toplama; kota tetikleyicileri.
-- 0070 — yonetici tarayicisindan katalog toplama: kota, kapsam, ara depo (karar 0117)
--
-- YALNIZCA EKLEME. Yeni tablolar ve tetikleyiciler; mevcut hicbir sey degismez.
--
-- Akis: yonetici tarayicisi kaynaktan (Hepsiburada) veriyi okur -> TS kimlikli
-- istekle `catalog_intake_record`e YALNIZCA SATIR EKLER -> Python is
-- (`python -m feeds hb-merge`) mevcut offer/price_point modeline birlestirir.
-- TS offer yazmaz (mimari sinir). Katalog yazimi `offer` modelindedir; ayri
-- veritabani ya da ayri urun tablosu yok.
--
-- KOTA SISTEM SEVIYESINDEDIR: kaynak basina en az `min_interval_days` aralik ve
-- takvim ayinda (UTC) en fazla `max_runs_per_month` toplama kosusu. Tetikleyici
-- uygulama kodundan bagimsiz calisir; `arilla_app` politikayi DEGISTIREMEZ.
-- Ilk yukleme de ayni kotaya tabidir (muaf degil).

-- ---------------------------------------------------------------------------
-- KAYNAK POLITIKASI
-- ---------------------------------------------------------------------------
CREATE TABLE collection_source (
    source               TEXT        PRIMARY KEY CHECK (source ~ '^[a-z0-9_]{2,40}$'),
    merchant_slug        TEXT        NOT NULL CHECK (char_length(merchant_slug) BETWEEN 1 AND 80),
    min_interval_days    SMALLINT    NOT NULL CHECK (min_interval_days >= 1),
    max_runs_per_month   SMALLINT    NOT NULL CHECK (max_runs_per_month >= 1),
    -- Kosunun en fazla yasam suresi (gun). Aralik'tan KISA olmak zorunda: iki
    -- kosu hicbir zaman ust uste binmez.
    run_window_days      SMALLINT    NOT NULL CHECK (run_window_days >= 1),
    -- Kosu basina kaynaga atilabilecek istek tavani (isletici guvenlik valfi;
    -- kaynagin bildirdigi bir sayi DEGILDIR).
    -- Ilk yukleme ile sonraki (haftalik) guncelleme AYRI butcelidir; ikisi de ayarlanabilir
    -- (politika yalnizca sahip rol/migration ile degisir). Ilk yukleme kotadan MUAF DEGILDIR:
    -- ayni aralik ve ay tavanina tabidir.
    initial_max_requests INTEGER     NOT NULL CHECK (initial_max_requests >= 1),
    refresh_max_requests INTEGER     NOT NULL CHECK (refresh_max_requests >= 1),
    enabled              BOOLEAN     NOT NULL DEFAULT FALSE,
    -- Iznin dayanagi. Hepsi KULLANICI BEYANIDIR; belgeler bagimsiz incelenmemistir.
    --   verbal_reported       kullanicinin bildirdigi sozlu izin
    --   written_email_reported kullanicinin bildirdigi yazili e-posta izni (belge gosterilmedi)
    --   declared_extended     kullanicinin bildirdigi, yukaridakilerden GENIS kapsam
    --                         (not zorunlu; politika ancak bu dayanakla gevsetilebilir)
    --   written_agreement / public_feed  sozlesme / herkese acik besleme
    permission_basis     TEXT        NOT NULL
                         CHECK (permission_basis IN ('verbal_reported', 'written_email_reported',
                                'declared_extended', 'written_agreement', 'public_feed',
                                'terms_silent_accepted')),
    -- Ilk yukleme kota disi mi. Varsayilan HAYIR; yalnizca ayri kapsam beyan edilmisse
    -- ('declared_extended' + not) acilabilir.
    initial_load_exempt  BOOLEAN     NOT NULL DEFAULT FALSE,
    permission_note      TEXT        CHECK (permission_note IS NULL OR char_length(permission_note) <= 500),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT collection_source_window_lt_interval CHECK (run_window_days < min_interval_days),
    -- Bildirilen kapsamin (>= 7 gun, ayda <= 4) disina POLITIKA gevsetilemez; gevsetmek icin
    -- once izin dayanagi 'declared_extended' (notlu) ya da sozlesmeye yukseltilir.
    CONSTRAINT collection_source_reported_scope CHECK (
        permission_basis NOT IN ('verbal_reported', 'written_email_reported')
        OR (min_interval_days >= 7 AND max_runs_per_month <= 4 AND NOT initial_load_exempt)),
    CONSTRAINT collection_source_exempt_needs_declaration CHECK (
        NOT initial_load_exempt
        OR (permission_basis IN ('declared_extended', 'written_agreement')
            AND permission_note IS NOT NULL))
);

INSERT INTO collection_source
    (source, merchant_slug, min_interval_days, max_runs_per_month, run_window_days,
     initial_max_requests, refresh_max_requests, enabled, permission_basis, permission_note)
VALUES
    ('hepsiburada', 'hepsiburada', 7, 4, 6, 500, 500, FALSE, 'written_email_reported',
     'Kullanici beyani (Ekim 2026): e-posta ile bildirilen izin; admin tarayicisindan veri erisimi, '
     || 'PostgreSQL''de saklama, haftada en fazla 1 yenileme, ayda en fazla 4. Belgeler bagimsiz '
     || 'incelenmedi; imzali sozlesme degil.');

-- 0079 (karar 0118): Trendyol; KAPALI gelir, kullanici beyani yazili e-posta izni, ayni kota.
INSERT INTO collection_source
    (source, merchant_slug, min_interval_days, max_runs_per_month, run_window_days,
     initial_max_requests, refresh_max_requests, enabled, permission_basis, permission_note)
VALUES
    ('trendyol', 'trendyol', 7, 4, 6, 500, 500, FALSE, 'written_email_reported',
     'Kullanici beyani (15 Ekim 2026): Trendyol''dan yazili izin e-postasi alindi; belge paylasilmadi, '
     || 'sistemde yok ve incelenmedi. Resmi API ve CORS yok; yonetici tarayicisinda acilan sayfadan ek ag '
     || 'istegi olmadan okuma. En az 7 gun arayla, takvim ayinda en fazla 4 guncelleme; ilk yukleme dahil.')
ON CONFLICT (source) DO NOTHING;

-- 0131 (karar 0240): n11; KAPALI gelir, Trendyol ile ayni kosullar (kullanici beyani).
INSERT INTO collection_source
    (source, merchant_slug, min_interval_days, max_runs_per_month, max_runs_per_week,
     run_window_days, initial_max_requests, refresh_max_requests, enabled, permission_basis,
     permission_note)
VALUES
    ('n11', 'n11', 0, 400, 100, 6, 500, 500, FALSE, 'declared_extended',
     'Kullanici beyani (4 Aralik 2026), belge incelenmedi: n11 ile anlasma, Trendyol ile ayni kosullar: '
     || 'haftada en fazla 100, takvim ayinda en fazla 400 kosu. Yonetici tarayicisinda acilan sayfadan '
     || 'ek ag istegi olmadan okuma (karar 0240).')
ON CONFLICT (source) DO NOTHING;

-- 0132 (karar 0241): PttAVM; KAPALI gelir.
INSERT INTO collection_source
    (source, merchant_slug, min_interval_days, max_runs_per_month, max_runs_per_week,
     run_window_days, initial_max_requests, refresh_max_requests, enabled, permission_basis,
     permission_note)
VALUES
    ('pttavm', 'pttavm', 0, 400, 100, 6, 500, 500, FALSE, 'declared_extended',
     'Kullanici beyani (4 Aralik 2026), belge incelenmedi: PttAVM ile anlasma, Trendyol ile ayni kosullar: '
     || 'haftada en fazla 100, takvim ayinda en fazla 400 kosu. Yonetici tarayicisinda acilan sayfadan '
     || 'ek ag istegi olmadan okuma (karar 0241).')
ON CONFLICT (source) DO NOTHING;

-- 0133 (karar 0242): Pazarama; KAPALI gelir.
INSERT INTO collection_source
    (source, merchant_slug, min_interval_days, max_runs_per_month, max_runs_per_week,
     run_window_days, initial_max_requests, refresh_max_requests, enabled, permission_basis,
     permission_note)
VALUES
    ('pazarama', 'pazarama', 0, 400, 100, 6, 500, 500, FALSE, 'declared_extended',
     'Kullanici beyani (4 Aralik 2026), belge incelenmedi: Pazarama ile anlasma, Trendyol ile ayni kosullar: '
     || 'haftada en fazla 100, takvim ayinda en fazla 400 kosu. Yonetici tarayicisinda acilan sayfadan '
     || 'ek ag istegi olmadan okuma (karar 0242).')
ON CONFLICT (source) DO NOTHING;

-- 0135 (karar 0249): Gratis ve Rossmann; KAPALI gelir.
INSERT INTO collection_source
    (source, merchant_slug, min_interval_days, max_runs_per_month, max_runs_per_week,
     run_window_days, initial_max_requests, refresh_max_requests, enabled, permission_basis,
     permission_note)
VALUES
    ('gratis', 'gratis', 0, 400, 100, 6, 500, 500, FALSE, 'declared_extended',
     'Kullanici beyani (4 Aralik 2026), belge incelenmedi: Gratis ile anlasma, Trendyol ile ayni kosullar: '
     || 'haftada en fazla 100, takvim ayinda en fazla 400 kosu. Yonetici tarayicisinda acilan sayfadan '
     || 'ek ag istegi olmadan okuma (karar 0249).'),
    ('rossmann', 'rossmann', 0, 400, 100, 6, 500, 500, FALSE, 'declared_extended',
     'Kullanici beyani (4 Aralik 2026), belge incelenmedi: Rossmann ile anlasma, Trendyol ile ayni kosullar: '
     || 'haftada en fazla 100, takvim ayinda en fazla 400 kosu. Yonetici tarayicisinda acilan sayfadan '
     || 'ek ag istegi olmadan okuma (karar 0249).')
ON CONFLICT (source) DO NOTHING;

-- ---------------------------------------------------------------------------
-- TOPLAMA KOSUSU (kota defteri)
-- ---------------------------------------------------------------------------
CREATE TABLE collection_run (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source           TEXT        NOT NULL REFERENCES collection_source(source),
    -- Kosuyu baslatan yonetici. Hesap silinse de kosu kaydi kalir.
    started_by       BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    -- 'initial': kaynagin ilk kotaya sayilan koşusu; sonrakiler 'refresh'. Tetikleyici yazar.
    kind             TEXT        NOT NULL DEFAULT 'initial' CHECK (kind IN ('initial', 'refresh')),
    status           TEXT        NOT NULL DEFAULT 'open'
                     CHECK (status IN ('open', 'completed', 'aborted', 'released')),
    -- Tetikleyici sunucu saatiyle yazar; istemci geriye tarihleyemez.
    reserved_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at       TIMESTAMPTZ NOT NULL,
    closed_at        TIMESTAMPTZ,
    requests_made    INTEGER     NOT NULL DEFAULT 0 CHECK (requests_made >= 0),
    max_requests     INTEGER     NOT NULL CHECK (max_requests >= 1),
    -- Kosu ayarlari (sorgu listesi sayisi, sayfa tavani); sir icermez.
    options          JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(options) = 'object'),
    -- Yarim kalan kosuyu surdurmek icin tarayici kontrol noktasi.
    checkpoint       JSONB       CHECK (checkpoint IS NULL OR (jsonb_typeof(checkpoint) = 'object'
                                                              AND pg_column_size(checkpoint) <= 65536)),
    -- Kapanista: kapsam ozeti (toplam ozgun urun, tavana takilan sorgular...).
    summary          JSONB       CHECK (summary IS NULL OR jsonb_typeof(summary) = 'object'),
    CONSTRAINT collection_run_budget CHECK (requests_made <= max_requests),
    CONSTRAINT collection_run_released_unused CHECK (status <> 'released' OR requests_made = 0),
    CONSTRAINT collection_run_closed CHECK ((status = 'open') = (closed_at IS NULL))
);
-- Acik kosu kaynak basina tek.
CREATE UNIQUE INDEX collection_run_one_open_uniq ON collection_run (source) WHERE status = 'open';
CREATE INDEX collection_run_source_idx ON collection_run (source, reserved_at DESC);

-- 0124 (karar 0229): zamanlanmis toplama sablonlari. Yalniz adres listesi; kota/butce kaynak
-- politikasindan gelir. Zamanlayici etkin sablonlari en uzun suredir calismayandan baslayarak kullanir.
CREATE TABLE collection_template (
    id              BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source          TEXT        NOT NULL REFERENCES collection_source(source),
    name            TEXT        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    urls            TEXT[]      NOT NULL,
    -- 0127 (karar 0232): HB sorgu sablonu. Ya urls (1-500) ya queries (1-5000), ikisi birden degil.
    queries         TEXT[]      NOT NULL DEFAULT '{}',
    pages_per_list  SMALLINT    NOT NULL DEFAULT 1 CHECK (pages_per_list BETWEEN 1 AND 10),
    enabled         BOOLEAN     NOT NULL DEFAULT TRUE,
    last_run_at     TIMESTAMPTZ,
    updated_by      BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT collection_template_name_uniq UNIQUE (source, name),
    CONSTRAINT collection_template_items_check CHECK (
        (cardinality(urls) BETWEEN 1 AND 500 AND cardinality(queries) = 0)
        OR (cardinality(urls) = 0 AND cardinality(queries) BETWEEN 1 AND 5000)
    )
);
CREATE INDEX collection_template_pick_idx
    ON collection_template (source, last_run_at NULLS FIRST, id) WHERE enabled;

-- 0075 (karar 0124): hacim kotasi. Referans ozet; gercek tanim migration'dadir.
--   collection_source: min_interval_days >= 0 (0 = aralik yok), max_runs_per_month NULL olabilir,
--     daily_max_requests / monthly_max_requests / monthly_max_products INTEGER (NULL = uygulanmaz);
--     collection_source_window_lt_interval yalniz min_interval_days > 0 iken uygulanir;
--     collection_source_reported_scope korunur (bildirilen izinde max_runs_per_month NOT NULL ve <= 4).
-- 0119 (karar 0220/0221 eki): collection_source.max_runs_per_week SMALLINT (NULL = uygulanmaz,
--     >= 1); collection_run_quota_guard kayan 7 gunde kosu sayisini da denetler
--     (`collection_quota_week`). HB ve Trendyol icin 100; HB aylik kosu siniri 400
--     (kullanici beyani 26 Kasim 2026, belge incelenmedi).
--   collection_run: requests_reserved INTEGER (HTTP isteginden ONCE rezerve, azalmaz,
--     requests_made <= requests_reserved <= max_requests), products_counted BIGINT.
CREATE TABLE collection_usage_day (
    source      TEXT        NOT NULL REFERENCES collection_source(source),
    usage_date  DATE        NOT NULL,          -- UTC gun
    requests    BIGINT      NOT NULL DEFAULT 0 CHECK (requests >= 0),
    products    BIGINT      NOT NULL DEFAULT 0 CHECK (products >= 0),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (source, usage_date)
);
-- Yalniz collection_run_usage_guard (SECURITY DEFINER, BEFORE UPDATE on collection_run) yazar;
-- arilla_app: SELECT. Gunluk/aylik istek ve aylik urun tavani advisory kilit altinda denetlenir.

CREATE FUNCTION collection_run_quota_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    pol collection_source%ROWTYPE;
    last_at TIMESTAMPTZ;
    next_at TIMESTAMPTZ;
    month_runs INTEGER;
BEGIN
    SELECT * INTO pol FROM collection_source WHERE source = NEW.source;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'collection_source_unknown' USING ERRCODE = 'P0001';
    END IF;
    IF NOT pol.enabled THEN
        RAISE EXCEPTION 'collection_disabled' USING ERRCODE = 'P0001';
    END IF;
    -- Ayni kaynakta eszamanli iki rezervasyon sirayla degerlendirilir.
    PERFORM pg_advisory_xact_lock(hashtextextended('collection_run:' || NEW.source, 0));

    NEW.reserved_at := now();
    NEW.status := 'open';
    NEW.closed_at := NULL;
    NEW.requests_made := 0;
    NEW.expires_at := NEW.reserved_at + make_interval(days => pol.run_window_days);
    -- Ilk koşu = kota defterinde kotaya sayilan baska koşu yok.
    NEW.kind := CASE WHEN EXISTS (SELECT 1 FROM collection_run
                                   WHERE source = NEW.source AND status <> 'released')
                     THEN 'refresh' ELSE 'initial' END;
    NEW.max_requests := CASE NEW.kind WHEN 'initial' THEN pol.initial_max_requests
                                      ELSE pol.refresh_max_requests END;

    -- 'released' (hic istek atilmadan birakilan) kosu kotadan dusulur.
    SELECT max(reserved_at) INTO last_at
      FROM collection_run
     WHERE source = NEW.source AND status <> 'released'
       AND NOT (kind = 'initial' AND pol.initial_load_exempt);
    IF last_at IS NOT NULL THEN
        next_at := last_at + make_interval(days => pol.min_interval_days);
        IF NEW.reserved_at < next_at THEN
            RAISE EXCEPTION 'collection_quota_interval' USING ERRCODE = 'P0001',
                DETAIL = 'next_allowed_at=' || to_char((next_at AT TIME ZONE 'UTC'),
                                                       'YYYY-MM-DD"T"HH24:MI:SS"Z"');
        END IF;
    END IF;

    SELECT count(*) INTO month_runs
      FROM collection_run
     WHERE source = NEW.source AND status <> 'released'
       AND NOT (kind = 'initial' AND pol.initial_load_exempt)
       AND date_trunc('month', reserved_at AT TIME ZONE 'UTC')
         = date_trunc('month', NEW.reserved_at AT TIME ZONE 'UTC');
    IF month_runs >= pol.max_runs_per_month THEN
        RAISE EXCEPTION 'collection_quota_month' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER collection_run_quota_guard_trg
    BEFORE INSERT ON collection_run
    FOR EACH ROW EXECUTE FUNCTION collection_run_quota_guard();

-- Kimlik alanlari ve rezervasyon zamani degistirilemez; kapanan kosu yeniden acilmaz.
CREATE FUNCTION collection_run_immutable_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.source IS DISTINCT FROM OLD.source
       OR NEW.reserved_at IS DISTINCT FROM OLD.reserved_at
       OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
       OR NEW.max_requests IS DISTINCT FROM OLD.max_requests
       OR NEW.kind IS DISTINCT FROM OLD.kind
       OR NEW.started_by IS DISTINCT FROM OLD.started_by THEN
        RAISE EXCEPTION 'collection_run_immutable' USING ERRCODE = 'P0001';
    END IF;
    IF OLD.status <> 'open' THEN
        RAISE EXCEPTION 'collection_run_closed' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.requests_made < OLD.requests_made THEN
        RAISE EXCEPTION 'collection_requests_decrease' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.status <> 'open' AND NEW.closed_at IS NULL THEN
        NEW.closed_at := now();
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER collection_run_immutable_guard_trg
    BEFORE UPDATE ON collection_run
    FOR EACH ROW EXECUTE FUNCTION collection_run_immutable_guard();

-- ---------------------------------------------------------------------------
-- KAPSAM TAKIBI: kesif birimi = (sorgu, sayfa)
-- ---------------------------------------------------------------------------
-- Her kaynak istegi bir birimdir. Kapsam raporu buradan turetilir: kac sorgu,
-- kac sayfa, her sayfada kac urun, hangi sorgu SAYFA TAVANINA takildi.
CREATE TABLE collection_unit (
    run_id         BIGINT      NOT NULL REFERENCES collection_run(id),
    kind           TEXT        NOT NULL CHECK (kind IN ('query')),
    unit_key       TEXT        NOT NULL CHECK (char_length(unit_key) BETWEEN 1 AND 200),
    page           SMALLINT    NOT NULL DEFAULT 1 CHECK (page BETWEEN 1 AND 200),
    status         TEXT        NOT NULL CHECK (status IN ('done', 'empty', 'failed', 'blocked')),
    items_found    INTEGER     NOT NULL DEFAULT 0 CHECK (items_found >= 0),
    -- Sayfanin onceki sayfalarda GORULMEMIS urun sayisi (sayfalama calisiyor mu kaniti).
    items_new      INTEGER     NOT NULL DEFAULT 0 CHECK (items_new >= 0),
    -- Kaynagin bildirdigi toplam (yoksa NULL; uydurulmaz).
    total_hint     INTEGER     CHECK (total_hint IS NULL OR total_hint >= 0),
    error_code     TEXT        CHECK (error_code IS NULL OR error_code ~ '^[a-z0-9_]{2,60}$'),
    fetched_at     TIMESTAMPTZ NOT NULL,
    recorded_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (run_id, kind, unit_key, page)
);

-- ---------------------------------------------------------------------------
-- ARA DEPO: dogrulanmis kaynak kayitlari (offer'a Python birlestirir)
-- ---------------------------------------------------------------------------
-- (run_id, external_id) benzersiz: ayni kosuda tekrar eden urun TEK satirdir.
-- Kosular arasi tekrar `offer (merchant_id, external_id)` ile cozulur.
-- `source_observed_at`: kaynaktan okunma ani (istemci saati, sunucuda
-- [reserved_at, now()] araligina kisitlanir). `received_at`: sunucuya geldigi an.
CREATE TABLE catalog_intake_record (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id             BIGINT      NOT NULL REFERENCES collection_run(id),
    external_id        TEXT        NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 200),
    title              TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 500),
    url                TEXT        NOT NULL CHECK (char_length(url) <= 2048 AND url ~ '^https://'),
    price_minor        BIGINT      NOT NULL CHECK (price_minor > 0),
    list_price_minor   BIGINT      CHECK (list_price_minor IS NULL OR list_price_minor > 0),
    currency           CHAR(3)     NOT NULL CHECK (currency = 'TRY'),
    in_stock           BOOLEAN,
    image_url          TEXT        CHECK (image_url IS NULL OR (char_length(image_url) <= 2048
                                                               AND image_url ~ '^https://')),
    brand              TEXT        CHECK (brand IS NULL OR char_length(brand) <= 200),
    category_raw       TEXT        CHECK (category_raw IS NULL OR char_length(category_raw) <= 500),
    seller_external_id TEXT        CHECK (seller_external_id IS NULL OR char_length(seller_external_id) <= 200),
    seller_name        TEXT        CHECK (seller_name IS NULL OR char_length(seller_name) <= 300),
    -- Ana satici disindaki teklifler hedef degil. Varyant: kaynagin verdigi etiket (or. renk/beden).
    variant_label      TEXT        CHECK (variant_label IS NULL OR char_length(variant_label) <= 200),
    gtin               TEXT        CHECK (gtin IS NULL OR gtin ~ '^[0-9]{8,14}$'),
    -- Hangi sorgu bu urunu buldu (kesif izi; kategori DEGILDIR).
    found_via          TEXT        CHECK (found_via IS NULL OR char_length(found_via) <= 200),
    -- 0079 (karar 0118): Trendyol alanlari, hepsi NULL olabilir.
    image_urls         JSONB       CHECK (image_urls IS NULL OR (jsonb_typeof(image_urls) = 'array'
                                          AND jsonb_array_length(image_urls) BETWEEN 1 AND 6)),
    group_external_id  TEXT        CHECK (group_external_id IS NULL OR group_external_id ~ '^[0-9]{1,20}$'),
    variant_external_id TEXT       CHECK (variant_external_id IS NULL OR variant_external_id ~ '^[0-9A-Za-z_-]{1,100}$'),
    -- Sepette uygulanan KOSULLU fiyat; satis fiyati DEGILDIR (price_minor/price_point'a girmez).
    basket_price_minor BIGINT      CHECK (basket_price_minor IS NULL OR basket_price_minor > 0),
    -- 0127 (karar 0232): urun ozellikleri (satici beyani; anahtar -> metin, <= 40 cift, <= 8 KB).
    attributes         JSONB       CHECK (attributes IS NULL OR (jsonb_typeof(attributes) = 'object'
                                          AND pg_column_size(attributes) <= 8192)),
    source_page        TEXT        CHECK (source_page IS NULL OR source_page IN ('search_page', 'product_page', 'listing_page')),
    source_observed_at TIMESTAMPTZ NOT NULL,
    received_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    merged_at          TIMESTAMPTZ,
    CONSTRAINT catalog_intake_run_external_uniq UNIQUE (run_id, external_id)
);
CREATE INDEX catalog_intake_pending_idx ON catalog_intake_record (run_id, id) WHERE merged_at IS NULL;

-- Yalniz ACIK ve suresi dolmamis kosuya kayit eklenir; kaynak zamani makul olmali.
CREATE FUNCTION catalog_intake_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    run collection_run%ROWTYPE;
BEGIN
    SELECT * INTO run FROM collection_run WHERE id = NEW.run_id;
    IF NOT FOUND OR run.status <> 'open' THEN
        RAISE EXCEPTION 'collection_run_not_open' USING ERRCODE = 'P0001';
    END IF;
    IF now() >= run.expires_at THEN
        RAISE EXCEPTION 'collection_run_expired' USING ERRCODE = 'P0001';
    END IF;
    NEW.received_at := now();
    IF NEW.source_observed_at < run.reserved_at - interval '5 minutes'
       OR NEW.source_observed_at > now() + interval '5 minutes' THEN
        RAISE EXCEPTION 'collection_observed_at_out_of_range' USING ERRCODE = 'P0001';
    END IF;
    NEW.merged_at := NULL;
    RETURN NEW;
END $$;

CREATE TRIGGER catalog_intake_guard_trg
    BEFORE INSERT ON catalog_intake_record
    FOR EACH ROW EXECUTE FUNCTION catalog_intake_guard();

-- ---------------------------------------------------------------------------
-- KAYNAK ILANINDAN URUN AKTARIMI (0074, karar 0121)
-- ---------------------------------------------------------------------------
-- Kaynak basina kontrol noktasi; parti + kontrol noktasi ayni islemde yazilir.
CREATE TABLE catalog_build_state (
    merchant_id    BIGINT      PRIMARY KEY REFERENCES merchant(id),
    last_offer_id  BIGINT      NOT NULL DEFAULT 0 CHECK (last_offer_id >= 0),
    scanned        BIGINT      NOT NULL DEFAULT 0 CHECK (scanned >= 0),
    created        BIGINT      NOT NULL DEFAULT 0 CHECK (created >= 0),
    existing       BIGINT      NOT NULL DEFAULT 0 CHECK (existing >= 0),
    skipped        JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(skipped) = 'object'),
    started_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at   TIMESTAMPTZ
);

-- ---------------------------------------------------------------------------
-- YETKILER
-- ---------------------------------------------------------------------------
-- Politika yalnizca sahip rol/migration ile degisir; uygulama okur.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON collection_source FROM arilla_app;
GRANT SELECT ON collection_source TO arilla_app;
-- Kota defterinden satir silinemez (silme kotayi sifirlardi).
REVOKE DELETE, TRUNCATE ON collection_run FROM arilla_app;
REVOKE DELETE, TRUNCATE ON collection_unit FROM arilla_app;
-- Ara depo: TS yalnizca ekler; birlestirme (`merged_at`) Python'dadir ve ayni rolu kullanir.
-- Kayit icerigi sonradan degistirilemez: yalnizca `merged_at` guncellenebilir.
REVOKE UPDATE ON catalog_intake_record FROM arilla_app;
GRANT UPDATE (merged_at) ON catalog_intake_record TO arilla_app;
REVOKE TRUNCATE ON catalog_intake_record FROM arilla_app;

-- ---------------------------------------------------------------------------
-- 0073 (karar 0120): KATALOG KESIF DEFTERI VE SITEMAP KOSU ALTYAPISI
-- ---------------------------------------------------------------------------
-- collection_source: initial_run_window_days SMALLINT NULL (1..60), min_request_interval_ms INTEGER
--   NOT NULL DEFAULT 2000 (>=1000), initial_max_bytes / refresh_max_bytes BIGINT NOT NULL DEFAULT 1 GiB,
--   blocked_cooldown_minutes INTEGER NOT NULL DEFAULT 60.
-- collection_run: max_bytes (tetikleyici yazar), bytes_downloaded, download_approved_bytes,
--   download_approved_by -> app_user, download_approved_at, transfer_origin
--   ('unknown','vps','admin_wifi','admin_wired','admin_mobile');
--   CHECK bytes_downloaded <= download_approved_bytes <= max_bytes.
-- collection_unit: kind IN ('query','product_page','listing_page','sitemap_file'), page 1..1000,
--   status IN ('pending','done','empty','failed','blocked'), fetched_at NULL yalniz 'pending',
--   unit_seq, attempts, bytes_received; indeks collection_unit_resume_idx (run_id, kind, unit_seq)
--   WHERE status IN ('pending','failed').
CREATE TABLE catalog_discovery (
    source             TEXT        NOT NULL REFERENCES collection_source(source),
    external_id        TEXT        NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 100),
    code_kind          TEXT        NOT NULL CHECK (code_kind IN ('pm', 'p')),
    url                TEXT        NOT NULL CHECK (char_length(url) <= 2048 AND url ~ '^https://'),
    title              TEXT        CHECK (title IS NULL OR char_length(title) BETWEEN 1 AND 500),
    image_url          TEXT        CHECK (image_url IS NULL
                                          OR (char_length(image_url) <= 2048 AND image_url ~ '^https://')),
    source_unit_key    TEXT        NOT NULL CHECK (char_length(source_unit_key) BETWEEN 1 AND 200),
    first_seen_run_id  BIGINT      NOT NULL REFERENCES collection_run(id),
    last_seen_run_id   BIGINT      NOT NULL REFERENCES collection_run(id),
    first_seen_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- FIYAT KOLONU YOK; yalniz durum.
    price_state        TEXT        NOT NULL DEFAULT 'unpriced'
                       CHECK (price_state IN ('unpriced', 'listing_price', 'page_verified',
                                              'stale', 'unavailable')),
    price_checked_at   TIMESTAMPTZ,
    PRIMARY KEY (source, external_id),
    CONSTRAINT catalog_discovery_seen_order CHECK (last_seen_at >= first_seen_at),
    CONSTRAINT catalog_discovery_price_checked
        CHECK ((price_state = 'unpriced') = (price_checked_at IS NULL))
) WITH (fillfactor = 85, autovacuum_vacuum_scale_factor = 0.02,
        autovacuum_vacuum_insert_scale_factor = 0.05);
REVOKE DELETE, TRUNCATE ON catalog_discovery FROM arilla_app;
-- 0085 (karar 0130): fiyat durumu bilinen azinlik satirlar (panel sayimi).
CREATE INDEX catalog_discovery_priced_idx ON catalog_discovery (source, price_state)
    WHERE price_state <> 'unpriced';
-- 0092 (karar 0140): kaldırılma takibi. Yalnızca ekleme.
ALTER TABLE catalog_discovery
    ADD COLUMN presence TEXT NOT NULL DEFAULT 'present'
        CHECK (presence IN ('present', 'missing', 'removed')),
    ADD COLUMN missed_scans SMALLINT NOT NULL DEFAULT 0
        CHECK (missed_scans >= 0);
CREATE TABLE catalog_discovery_scan_state (
    source                TEXT        PRIMARY KEY REFERENCES collection_source(source),
    last_finalized_run_id BIGINT      NOT NULL REFERENCES collection_run(id),
    finalized_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- 0093 (karar 0140): kaldırılma takibi kısmi indeksi (concurrent).
CREATE INDEX catalog_discovery_unhealthy_idx ON catalog_discovery (source)
    WHERE presence <> 'present' OR missed_scans <> 0;

-- 0084 (karar 0130): kesif defterinden taslak urun aktarimi kontrol noktasi. Anahtar metin
-- oldugu icin `catalog_build_state`'ten ayri; parti + kontrol noktasi ayni islemde.
CREATE TABLE catalog_discovery_build_state (
    source            TEXT        PRIMARY KEY REFERENCES collection_source(source),
    last_external_id  TEXT        NOT NULL DEFAULT '' CHECK (char_length(last_external_id) <= 100),
    scanned           BIGINT      NOT NULL DEFAULT 0 CHECK (scanned >= 0),
    created           BIGINT      NOT NULL DEFAULT 0 CHECK (created >= 0),
    existing          BIGINT      NOT NULL DEFAULT 0 CHECK (existing >= 0),
    skipped           JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(skipped) = 'object'),
    started_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at      TIMESTAMPTZ
);

-- ---------------------------------------------------------------------------
-- TAKIP BAGLANTILARI (0080, karar 0115)
-- ---------------------------------------------------------------------------

CREATE TABLE tracking_link (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        TEXT        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    -- Kucuk harf ASCII, rakam, tire; 1-40 karakter; tire ile baslayip bitmez.
    -- Rezerve sistem yollari kodda (ve testte gercek rota klasorlerinden) denetlenir.
    slug        TEXT        NOT NULL
                CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
    -- Mutlak https adresi ya da kokten baslayan yol (`/`, `/trendler/x`). `//` ve `\` yok.
    -- Izinli alan adlari (yalniz ManiCepte) kodda dogrulanir; veritabani sekli korur.
    target_url  TEXT        NOT NULL
                CHECK (char_length(target_url) <= 2000
                       AND target_url !~ '[[:space:][:cntrl:][.backslash.]]'
                       AND (target_url ~ '^https://[^/?#]+' OR target_url ~ '^/([^/]|$)')),
    -- Serbest metin degil: kucuk harf/rakam/tire/alt cizgi. utm_source / utm_campaign olarak
    -- hedefe eklenir (Umami ve GA4 kampanya ayrimi icin).
    source      TEXT        CHECK (source IS NULL OR source ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
    campaign    TEXT        CHECK (campaign IS NULL OR campaign ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
    is_active   BOOLEAN     NOT NULL DEFAULT TRUE,
    created_by  BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT tracking_link_slug_uniq UNIQUE (slug)
);
CREATE INDEX tracking_link_created_idx ON tracking_link (created_at DESC, id DESC);

CREATE TABLE tracking_link_click_hour (
    link_id  BIGINT      NOT NULL REFERENCES tracking_link(id),
    -- UTC saat basi (`date_trunc('hour', now())`).
    hour     TIMESTAMPTZ NOT NULL CHECK (hour = date_trunc('hour', hour)),
    clicks   INTEGER     NOT NULL CHECK (clicks >= 0),
    PRIMARY KEY (link_id, hour)
);
CREATE INDEX tracking_link_click_hour_time_idx ON tracking_link_click_hour (hour);

-- Baglanti silinmez (pasife alinir); sayac satirlari toplu temizlik disinda silinmez.
REVOKE DELETE, TRUNCATE ON tracking_link FROM arilla_app;
REVOKE TRUNCATE ON tracking_link_click_hour FROM arilla_app;

-- ---------------------------------------------------------------------------
-- E-POSTA AYARLARI (0120, karar 0222)
-- ---------------------------------------------------------------------------

-- Tek satir (`id = 1`). Yeni bildirimler KAPALI, mevcut e-postalar ACIK doger. Giris ve kimlik
-- bilgisi e-postalarinin anahtari yoktur.
CREATE TABLE email_setting (
    id                    SMALLINT    PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    team_notifications    BOOLEAN     NOT NULL DEFAULT FALSE,
    visitor_confirmations BOOLEAN     NOT NULL DEFAULT FALSE,
    price_alerts          BOOLEAN     NOT NULL DEFAULT TRUE,
    marketing_emails      BOOLEAN     NOT NULL DEFAULT TRUE,
    updated_by            BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- KATALOG YAYIN KOTASI (0126, karar 0231)
-- ---------------------------------------------------------------------------

-- Magaza basina `catalog_build auto` yayin kotasi (kosu basina en fazla yayinlanan urun). Satir
-- varsa komut satirindaki `--publish-limit`in yerine gecer; yoksa komut satiri gecerlidir.
CREATE TABLE catalog_publish_setting (
    merchant_id    BIGINT      PRIMARY KEY REFERENCES merchant(id),
    publish_limit  INTEGER     NOT NULL CHECK (publish_limit BETWEEN 1000 AND 5000000),
    updated_by     BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- SOHBET TUR KAYDI (0128, karar 0233)
-- ---------------------------------------------------------------------------

-- `CHAT_TURN_V3` arkasinda. Tam metin ve kisitlar: migrations/0128_chat_turn.sql.
-- Her yazim `lease_epoch` kosulludur (fencing). Snapshot aramadan ONCE `computing` ile talep edilir.
CREATE TABLE chat_turn (
    id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id     UUID        NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
    -- Turu baslatan kullanici mesajinin `chat_message.seq` degeri.
    user_message_seq    INTEGER     NOT NULL,
    state               TEXT        NOT NULL DEFAULT 'received',
    -- Yonlendirici karari (model cagrisi gerekip gerekmedigi).
    route               TEXT,
    lease_owner         TEXT,
    lease_epoch         BIGINT      NOT NULL DEFAULT 0,
    lease_until         TIMESTAMPTZ,
    attempt             SMALLINT    NOT NULL DEFAULT 0,
    model_calls         SMALLINT    NOT NULL DEFAULT 0,
    cancel_requested_at TIMESTAMPTZ,
    -- Checkpoint: yorumlanmis niyet ve onu ureten cagrinin api_usage kimligi (FK yok: api_usage ayri yasam).
    intent              JSONB,
    intent_usage_id     BIGINT,
    last_event_seq      INTEGER     NOT NULL DEFAULT 0,
    outcome             TEXT,
    assistant_message_seq INTEGER,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at         TIMESTAMPTZ,
    CONSTRAINT chat_turn_user_message_unique UNIQUE (conversation_id, user_message_seq),
    CONSTRAINT chat_turn_state_check CHECK (state IN (
        'received', 'routed', 'interpreting', 'searching', 'results_ready', 'composing',
        'done', 'failed', 'cancelled', 'superseded'
    )),
    CONSTRAINT chat_turn_route_check CHECK (route IS NULL OR route IN (
        'structured_action', 'clarify_answer', 'view_change', 'product_question', 'free_text', 'link'
    )),
    CONSTRAINT chat_turn_outcome_check CHECK (outcome IS NULL OR outcome IN (
        'ok', 'partial', 'no_results', 'timeout', 'failed', 'clarify', 'answered',
        'cancelled', 'superseded'
    )),
    CONSTRAINT chat_turn_counts_check CHECK (
        lease_epoch >= 0 AND attempt BETWEEN 0 AND 20 AND model_calls BETWEEN 0 AND 10
        AND last_event_seq >= 0 AND user_message_seq >= 1
    ),
    CONSTRAINT chat_turn_lease_owner_check CHECK (
        lease_owner IS NULL OR char_length(lease_owner) <= 80
    ),
    CONSTRAINT chat_turn_intent_check CHECK (
        intent IS NULL OR (jsonb_typeof(intent) = 'object' AND pg_column_size(intent) <= 8192)
    ),
    CONSTRAINT chat_turn_terminal_check CHECK (
        (state IN ('done', 'failed', 'cancelled', 'superseded')) = (finished_at IS NOT NULL)
    )
);

-- Kurtarma supurucusu: biten turlar indekste yok.
CREATE INDEX chat_turn_open_lease_idx
    ON chat_turn (lease_until)
    WHERE state NOT IN ('done', 'failed', 'cancelled', 'superseded');
CREATE INDEX chat_turn_conversation_idx
    ON chat_turn (conversation_id, user_message_seq DESC);
-- Olay saklama (7 gun) icin biten turlar.
CREATE INDEX chat_turn_finished_idx
    ON chat_turn (finished_at)
    WHERE finished_at IS NOT NULL;

CREATE TABLE chat_turn_event (
    turn_id     UUID        NOT NULL REFERENCES chat_turn(id) ON DELETE CASCADE,
    event_seq   INTEGER     NOT NULL,
    kind        TEXT        NOT NULL,
    payload     JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (turn_id, event_seq),
    CONSTRAINT chat_turn_event_seq_check CHECK (event_seq >= 1),
    CONSTRAINT chat_turn_event_kind_check CHECK (kind IN (
        'stage', 'clarify', 'results', 'block', 'actions', 'partial_error', 'done'
    )),
    CONSTRAINT chat_turn_event_payload_check CHECK (
        jsonb_typeof(payload) = 'object' AND pg_column_size(payload) <= 32768
    )
);

-- Olay eklenir, degistirilmez; saklama silmesi DELETE ile yapilir.
REVOKE UPDATE ON chat_turn_event FROM arilla_app;

CREATE TABLE chat_turn_result (
    turn_id            UUID        NOT NULL REFERENCES chat_turn(id) ON DELETE CASCADE,
    -- Siralama + sayfa penceresi kimligi (or. `secilen:1`).
    view_key           TEXT        NOT NULL,
    state              TEXT        NOT NULL DEFAULT 'computing',
    -- Talep belirteci: tur kirasi icinde `lease_epoch`, tur bittikten sonraki gorunumlerde rastgele.
    computed_by_epoch  BIGINT      NOT NULL,
    -- Son talep zamani; kirasiz gorunum talebinde bayatlik buradan olculur.
    claimed_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Surum damgalari: query_hash, intent_hash, resolver_version, search_version...
    versions           JSONB       NOT NULL DEFAULT '{}'::jsonb,
    -- Siralı kartlar: [{productId, offerId, priceKurus, currency, rank}]; metin yok.
    items              JSONB,
    total              INTEGER,
    total_kind         TEXT,
    store_count        INTEGER,
    outcome            TEXT,
    price_observed_at  TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at       TIMESTAMPTZ,
    PRIMARY KEY (turn_id, view_key),
    CONSTRAINT chat_turn_result_view_key_check CHECK (view_key ~ '^[a-z_]{1,24}:[0-9]{1,4}$'),
    CONSTRAINT chat_turn_result_state_check CHECK (state IN ('computing', 'ready', 'failed')),
    CONSTRAINT chat_turn_result_total_kind_check CHECK (
        total_kind IS NULL OR total_kind IN ('exact', 'at_least', 'truncated')
    ),
    CONSTRAINT chat_turn_result_outcome_check CHECK (outcome IS NULL OR outcome IN (
        'ok', 'partial', 'no_results', 'timeout', 'failed'
    )),
    CONSTRAINT chat_turn_result_versions_check CHECK (
        jsonb_typeof(versions) = 'object' AND pg_column_size(versions) <= 2048
    ),
    CONSTRAINT chat_turn_result_items_check CHECK (
        items IS NULL OR (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) <= 96
                          AND pg_column_size(items) <= 65536)
    ),
    CONSTRAINT chat_turn_result_counts_check CHECK (
        computed_by_epoch >= 0 AND (total IS NULL OR total >= 0)
        AND (store_count IS NULL OR store_count >= 0)
    ),
    -- `ready` satiri tam olmalidir; yarim yazilmis snapshot okunamaz.
    CONSTRAINT chat_turn_result_ready_check CHECK (
        state <> 'ready'
        OR (items IS NOT NULL AND total IS NOT NULL AND outcome IS NOT NULL
            AND completed_at IS NOT NULL)
    )
);

-- ---------------------------------------------------------------------------
-- KATEGORI FACET PROFILI (0129, sohbet asistani plani F2)
-- ---------------------------------------------------------------------------

-- Gece isi (`python -m facet_profile`) yazar; netlestirme politikasi yalniz okur. Tam metin:
-- migrations/0129_category_facet_profile.sql.
CREATE TABLE category_facet_profile (
    category_id      BIGINT      PRIMARY KEY REFERENCES category(id) ON DELETE CASCADE,
    profile_version  SMALLINT    NOT NULL,
    product_count    INTEGER     NOT NULL,
    sample_size      INTEGER     NOT NULL,
    priced_share     REAL        NOT NULL,
    -- Kurus; fiyatli urun yoksa NULL. p10 <= p25 <= p50 <= p75 <= p90.
    price_p10        BIGINT,
    price_p25        BIGINT,
    price_p50        BIGINT,
    price_p75        BIGINT,
    price_p90        BIGINT,
    -- [{"brand": "...", "share": 0.12}] en fazla 10.
    top_brands       JSONB       NOT NULL DEFAULT '[]'::jsonb,
    brand_fill       REAL        NOT NULL DEFAULT 0,
    color_fill       REAL        NOT NULL DEFAULT 0,
    -- {"ram": {"fill": 0.42, "values": [{"value": "16 gb", "share": 0.3}]}} en fazla 12 anahtar.
    attributes       JSONB       NOT NULL DEFAULT '{}'::jsonb,
    computed_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT category_facet_profile_counts_check CHECK (
        product_count >= 0 AND sample_size >= 0 AND sample_size <= product_count
        AND priced_share BETWEEN 0 AND 1 AND brand_fill BETWEEN 0 AND 1
        AND color_fill BETWEEN 0 AND 1 AND profile_version >= 1
    ),
    CONSTRAINT category_facet_profile_price_order CHECK (
        price_p10 IS NULL OR (
            price_p10 >= 0 AND price_p10 <= price_p25 AND price_p25 <= price_p50
            AND price_p50 <= price_p75 AND price_p75 <= price_p90
        )
    ),
    CONSTRAINT category_facet_profile_brands_check CHECK (
        jsonb_typeof(top_brands) = 'array' AND jsonb_array_length(top_brands) <= 10
    ),
    CONSTRAINT category_facet_profile_attributes_check CHECK (
        jsonb_typeof(attributes) = 'object' AND pg_column_size(attributes) <= 16384
    )
);

CREATE INDEX category_facet_profile_computed_idx
    ON category_facet_profile (computed_at);

-- ---------------------------------------------------------------------------
-- BAS ISIM ADAY HAVUZU (0130, karar 0236)
-- ---------------------------------------------------------------------------

-- `SEARCH_HEAD_POOL=on` iken saf bas isim sorgusunun aday dali buradan okunur; gece isi yazar.
-- Tam metin: migrations/0130_search_head_pool.sql.
CREATE TABLE search_head_pool_key (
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

CREATE TABLE search_head_pool (
    key_hash    TEXT     NOT NULL REFERENCES search_head_pool_key(key_hash) ON DELETE CASCADE,
    -- 0 = TRY teklifli bolum (offer_count > 0), 1 = yurt disi bolum (offer_count = 0).
    part        SMALLINT NOT NULL,
    rank        INTEGER  NOT NULL,
    product_id  BIGINT   NOT NULL,
    PRIMARY KEY (key_hash, part, rank),
    CONSTRAINT search_head_pool_part_check CHECK (part IN (0, 1)),
    CONSTRAINT search_head_pool_rank_check CHECK (rank BETWEEN 1 AND 10000)
);

-- ---------------------------------------------------------------------------
-- SOHBET TUR METRIKLERI (0134, karar 0244)
-- ---------------------------------------------------------------------------

-- Tur basina asama sureleri, model cagrisi ve token (yalniz sayi). Tam metin:
-- migrations/0134_chat_turn_metric.sql. `api_usage.latency_ms` de bu migration ile eklenir.
CREATE TABLE chat_turn_metric (
    id             BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- turn: model turu; action: modelsiz aksiyon; view: sonuc snapshot aramasi.
    kind           TEXT        NOT NULL,
    turn_id        UUID        REFERENCES chat_turn(id) ON DELETE CASCADE,
    route          TEXT,
    outcome        TEXT,
    -- {"gemini": 1320, "search": 840, "persist": 12, "total": 2210, ...} (ms, tam sayi)
    stage_ms       JSONB       NOT NULL DEFAULT '{}'::jsonb,
    model_calls    SMALLINT    NOT NULL DEFAULT 0,
    input_tokens   INTEGER     NOT NULL DEFAULT 0,
    output_tokens  INTEGER     NOT NULL DEFAULT 0,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chat_turn_metric_kind_check CHECK (kind IN ('turn', 'action', 'view')),
    CONSTRAINT chat_turn_metric_text_check CHECK (
        (route IS NULL OR char_length(route) <= 40) AND (outcome IS NULL OR char_length(outcome) <= 40)
    ),
    CONSTRAINT chat_turn_metric_stage_check CHECK (
        jsonb_typeof(stage_ms) = 'object' AND pg_column_size(stage_ms) <= 2048
    ),
    CONSTRAINT chat_turn_metric_counts_check CHECK (
        model_calls BETWEEN 0 AND 10 AND input_tokens >= 0 AND output_tokens >= 0
    )
);

CREATE INDEX chat_turn_metric_created_idx ON chat_turn_metric (created_at);
CREATE INDEX chat_turn_metric_kind_created_idx ON chat_turn_metric (kind, created_at DESC);
CREATE INDEX chat_turn_metric_turn_idx ON chat_turn_metric (turn_id) WHERE turn_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- SOHBET PAYLASIM BAGLANTISI (0138, karar 0256)
-- ---------------------------------------------------------------------------

-- `CHAT_SHARE_ENABLED` arkasinda. Tam metin: migrations/0138_conversation_share.sql.
-- `token` yetkidir (capability URL); sohbet silinince CASCADE ile gider.
CREATE TABLE conversation_share (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID        NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
    user_id         BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    token           TEXT        NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at      TIMESTAMPTZ,
    -- 0141 (karar 0284): paylasilan son mesajin chat_message.seq degeri; sonradan eklenenler gorunmez.
    up_to_seq       INTEGER,
    CONSTRAINT conversation_share_up_to_seq_check CHECK (up_to_seq IS NULL OR up_to_seq >= 0),
    CONSTRAINT conversation_share_token_unique UNIQUE (token),
    CONSTRAINT conversation_share_token_check CHECK (token ~ '^[A-Za-z0-9_-]{22}$')
);

CREATE UNIQUE INDEX conversation_share_active_idx
    ON conversation_share (conversation_id)
    WHERE revoked_at IS NULL;
CREATE INDEX conversation_share_user_idx ON conversation_share (user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- CEVRIMDISI BASLIK TURU DENETIMI — 0139 (docs/decisions/0261)
-- Toplu is basligi bir kez okutur; istek yolu yalniz okur. Bos satir = denetlenmemis.
-- Tam metin: migrations/0139_product_title_type.sql.
-- ---------------------------------------------------------------------------

CREATE TABLE product_title_type (
    product_id      BIGINT      PRIMARY KEY REFERENCES product(id) ON DELETE CASCADE,
    product_type    TEXT        NOT NULL CHECK (char_length(product_type) BETWEEN 1 AND 80),
    product_role    TEXT        NOT NULL CHECK (product_role IN ('main', 'part', 'accessory', 'other')),
    type_confidence REAL        NOT NULL CHECK (type_confidence >= 0 AND type_confidence <= 1),
    model_version   TEXT        NOT NULL CHECK (char_length(model_version) BETWEEN 1 AND 80),
    title_hash      TEXT        NOT NULL CHECK (title_hash ~ '^[0-9a-f]{32}$'),
    classified_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX product_title_type_model_idx ON product_title_type (model_version, classified_at);

-- 0140 (karar 0273): sohbet ici arastirma. Tam metin: migrations/0140_chat_research.sql.

CREATE TABLE research_run (
    id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id  UUID        NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
    user_id          BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    user_message_seq INTEGER     NOT NULL,
    assistant_seq    INTEGER     NOT NULL,
    question         TEXT        NOT NULL,
    floor            TEXT        CHECK (floor IN ('light','full')),
    status           TEXT        NOT NULL DEFAULT 'queued'
                     CHECK (status IN ('queued','running','done','clarify','skipped','failed','cancelled')),
    -- plan: amac, olcutler, urunler. claims/report: yalniz status='done'.
    plan             JSONB,
    claims           JSONB,
    report           JSONB,
    clarify          TEXT,
    failure          TEXT,
    last_event_seq   INTEGER     NOT NULL DEFAULT 0,
    lease_until      TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at      TIMESTAMPTZ,
    CONSTRAINT research_run_message_unique UNIQUE (conversation_id, user_message_seq),
    CONSTRAINT research_run_question_check CHECK (char_length(question) BETWEEN 1 AND 1000)
);
CREATE INDEX research_run_user_idx ON research_run (user_id, status);

-- Yalniz gercekten olan adimlar (canli cizelge).
CREATE TABLE research_event (
    run_id     UUID        NOT NULL REFERENCES research_run(id) ON DELETE CASCADE,
    event_seq  INTEGER     NOT NULL,
    kind       TEXT        NOT NULL,
    payload    JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (run_id, event_seq)
);

-- Gunluk arastirma harcamasi (USD milyonda bir): kosu baslamadan en yuksek tahmin atomik ayrilir.
CREATE TABLE research_spend (
    day        DATE   PRIMARY KEY,
    usd_micros BIGINT NOT NULL CHECK (usd_micros >= 0)
);

-- ---------------------------------------------------------------------------
-- 0142 (karar 0286): KAYNAK URUN ANLIK GORUNTUSU (izinli zengin urun bilgisi)
-- ---------------------------------------------------------------------------
-- 0142 — Kaynak urun anlik goruntusu: izinli zengin urun bilgisi (docs/decisions/0286)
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

-- ---------------------------------------------------------------------------
-- 0143 (karar 0289): SNAPSHOT'A CINSIYET / HEDEF KITLE (HAM `product.gender` / `webGender`)
-- ---------------------------------------------------------------------------
ALTER TABLE source_product_snapshot
    ADD COLUMN IF NOT EXISTS gender_id SMALLINT CHECK (gender_id IS NULL OR gender_id >= 0),
    ADD COLUMN IF NOT EXISTS gender_label TEXT CHECK (gender_label IS NULL OR char_length(gender_label) <= 40),
    ADD COLUMN IF NOT EXISTS web_gender_id SMALLINT CHECK (web_gender_id IS NULL OR web_gender_id >= 0),
    ADD COLUMN IF NOT EXISTS web_gender_label TEXT CHECK (web_gender_label IS NULL OR char_length(web_gender_label) <= 40);

-- ---------------------------------------------------------------------------
-- 0144 (karar 0293): KAYNAKTAN BAGIMSIZ, KATEGORI FARKINDALIGI OLAN URUN OZELLIGI
-- ---------------------------------------------------------------------------
-- Tam metin: migrations/0144_product_attribute.sql.
CREATE TABLE attribute_definition (
    key        TEXT        PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,59}$'),
    label_tr   TEXT        NOT NULL CHECK (char_length(label_tr) BETWEEN 1 AND 120),
    value_type TEXT        NOT NULL CHECK (value_type IN ('number', 'enum', 'boolean', 'text', 'list')),
    unit       TEXT        CHECK (unit IS NULL OR char_length(unit) <= 20),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT attribute_definition_number_unit_check CHECK ((value_type = 'number') = (unit IS NOT NULL))
);

CREATE TABLE product_attribute (
    product_id         BIGINT      NOT NULL REFERENCES product(id) ON DELETE CASCADE,
    attribute_key      TEXT        NOT NULL REFERENCES attribute_definition(key),
    source             TEXT        NOT NULL CHECK (source ~ '^[a-z][a-z0-9_]{1,39}$'),
    source_key_id      BIGINT      NOT NULL CHECK (source_key_id >= 0),
    source_key_name    TEXT        NOT NULL CHECK (char_length(source_key_name) <= 80),
    source_value       TEXT        NOT NULL CHECK (char_length(source_value) <= 200),
    value_text         TEXT        CHECK (value_text IS NULL OR char_length(value_text) <= 200),
    value_number       NUMERIC(18, 6),
    value_number_max   NUMERIC(18, 6),
    bound              TEXT        CHECK (bound IS NULL OR bound IN ('min', 'max')),
    unit               TEXT        CHECK (unit IS NULL OR char_length(unit) <= 20),
    value_bool         BOOLEAN,
    value_tokens       TEXT[]      CHECK (value_tokens IS NULL OR cardinality(value_tokens) BETWEEN 1 AND 20),
    map_version        SMALLINT    NOT NULL CHECK (map_version >= 1),
    normalizer_version SMALLINT    NOT NULL CHECK (normalizer_version >= 1),
    snapshot_id        BIGINT      CHECK (snapshot_id IS NULL OR snapshot_id > 0),
    observed_at        TIMESTAMPTZ NOT NULL,
    written_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (product_id, attribute_key, source),
    CONSTRAINT product_attribute_one_value_check CHECK (
        (value_text IS NOT NULL)::int + (value_number IS NOT NULL)::int
        + (value_bool IS NOT NULL)::int + (value_tokens IS NOT NULL)::int = 1
    ),
    CONSTRAINT product_attribute_range_check CHECK (
        value_number_max IS NULL OR (value_number IS NOT NULL AND value_number_max > value_number)
    ),
    CONSTRAINT product_attribute_bound_value_check CHECK (bound IS NULL OR value_number IS NOT NULL)
);

-- "Su anahtar/deger iceren urunler" (filtre) ve "bu surumle yazilanlar" (geri alma) taramalari.
CREATE INDEX product_attribute_key_text_idx
    ON product_attribute (attribute_key, value_text) WHERE value_text IS NOT NULL;
CREATE INDEX product_attribute_key_number_idx
    ON product_attribute (attribute_key, value_number) WHERE value_number IS NOT NULL;
CREATE INDEX product_attribute_version_idx
    ON product_attribute (source, normalizer_version, map_version);

-- ---------------------------------------------------------------------------
-- 0145 (karar 0293): SAYI ANLAMLARI AYRI (`value_kind`) VE ALTERNATIF DEGERLER
-- ---------------------------------------------------------------------------
-- Tam metin: migrations/0145_product_attribute_value_kind.sql.
ALTER TABLE product_attribute
    ADD COLUMN IF NOT EXISTS value_kind TEXT,
    ADD COLUMN IF NOT EXISTS value_alternatives NUMERIC(18, 6)[];

UPDATE product_attribute SET value_kind = CASE
        WHEN value_tokens IS NOT NULL THEN 'list'
        WHEN value_bool IS NOT NULL THEN 'boolean'
        WHEN value_text IS NOT NULL THEN 'text'
        WHEN bound = 'min' THEN 'min'
        WHEN bound = 'max' THEN 'max'
        WHEN value_number_max IS NOT NULL THEN 'range'
        ELSE 'exact'
    END
 WHERE value_kind IS NULL;

ALTER TABLE product_attribute DROP CONSTRAINT IF EXISTS product_attribute_one_value_check;
ALTER TABLE product_attribute
    ADD CONSTRAINT product_attribute_one_value_check CHECK (
        (value_text IS NOT NULL)::int + (value_number IS NOT NULL)::int
        + (value_bool IS NOT NULL)::int + (value_tokens IS NOT NULL)::int
        + (value_alternatives IS NOT NULL)::int = 1
    ),
    ADD CONSTRAINT product_attribute_kind_check CHECK (
        value_kind IS NULL OR (value_kind IN ('exact', 'range', 'alternatives', 'min', 'max', 'text', 'boolean', 'list')
        AND CASE value_kind
            WHEN 'exact' THEN value_number IS NOT NULL AND value_number_max IS NULL AND bound IS NULL
            WHEN 'range' THEN value_number IS NOT NULL AND value_number_max IS NOT NULL AND bound IS NULL
            WHEN 'min' THEN value_number IS NOT NULL AND value_number_max IS NULL AND bound = 'min'
            WHEN 'max' THEN value_number IS NOT NULL AND value_number_max IS NULL AND bound = 'max'
            WHEN 'alternatives' THEN value_alternatives IS NOT NULL
                 AND cardinality(value_alternatives) >= 2 AND value_number IS NULL
            WHEN 'text' THEN value_text IS NOT NULL
            WHEN 'boolean' THEN value_bool IS NOT NULL
            WHEN 'list' THEN value_tokens IS NOT NULL
        END)
    );

-- ---------------------------------------------------------------------------
-- 0146 (karar 0296): MARKA KIMLIGI (KAYNAK MARKASI <-> KANONIK MARKA)
-- ---------------------------------------------------------------------------
-- Tam metin: migrations/0146_brand_identity.sql.
CREATE TABLE brand_alias (
    id             BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    brand_id       BIGINT      NOT NULL REFERENCES brand(id) ON DELETE CASCADE,
    alias_key      TEXT        NOT NULL CHECK (alias_key ~ '^[a-z0-9]{2,60}$'),
    alias_raw      TEXT        NOT NULL CHECK (char_length(alias_raw) BETWEEN 1 AND 80),
    kind           TEXT        NOT NULL CHECK (kind IN ('spelling', 'abbreviation', 'former_name', 'transliteration')),
    source         TEXT        CHECK (source IS NULL OR source ~ '^[a-z][a-z0-9_]{1,39}$'),
    status         TEXT        NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved')),
    note           TEXT        CHECK (note IS NULL OR char_length(note) <= 200),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX brand_alias_key_scope_uniq
    ON brand_alias (alias_key, COALESCE(source, ''));
CREATE INDEX brand_alias_brand_idx ON brand_alias (brand_id);

CREATE TABLE source_brand (
    source            TEXT        NOT NULL CHECK (source ~ '^[a-z][a-z0-9_]{1,39}$'),
    source_brand_id   BIGINT      NOT NULL CHECK (source_brand_id >= 0),
    web_brand_id      BIGINT      CHECK (web_brand_id IS NULL OR web_brand_id >= 0),
    name_raw          TEXT        NOT NULL CHECK (char_length(name_raw) <= 120),
    name_key          TEXT        NOT NULL CHECK (char_length(name_key) <= 120),
    brand_id          BIGINT      REFERENCES brand(id) ON DELETE SET NULL,
    status            TEXT        NOT NULL CHECK (status IN ('linked', 'unlinked', 'ambiguous', 'junk', 'seller', 'conflict')),
    basis             TEXT        NOT NULL CHECK (basis IN ('name_key', 'alias', 'manual', 'none')),
    evidence          JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(evidence) = 'object' AND pg_column_size(evidence) <= 4096),
    resolver_version  SMALLINT    NOT NULL CHECK (resolver_version >= 1),
    observed_at       TIMESTAMPTZ NOT NULL,
    written_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (source, source_brand_id),
    CONSTRAINT source_brand_linked_has_brand CHECK ((status = 'linked') = (brand_id IS NOT NULL))
);
CREATE INDEX source_brand_brand_idx ON source_brand (brand_id) WHERE brand_id IS NOT NULL;
CREATE INDEX source_brand_version_idx ON source_brand (source, resolver_version);

-- ---------------------------------------------------------------------------
-- 0147 (karar 0297): KAYNAK URUN KIMLIGI (MODEL, KONFIGURASYON, VARYANT, GTIN, BELIRSIZLIK)
-- ---------------------------------------------------------------------------
-- Tam metin: migrations/0147_source_product_identity.sql.
CREATE TABLE source_product_identity (
    source            TEXT        NOT NULL CHECK (source ~ '^[a-z][a-z0-9_]{1,39}$'),
    external_id       TEXT        NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 100),
    snapshot_id       BIGINT      CHECK (snapshot_id IS NULL OR snapshot_id > 0),
    status            TEXT        NOT NULL CHECK (status IN ('resolved', 'partial', 'ambiguous')),
    identity_key      TEXT        CHECK (identity_key IS NULL OR char_length(identity_key) <= 300),
    model_code        TEXT        CHECK (model_code IS NULL OR char_length(model_code) <= 100),
    model_code_basis  TEXT        CHECK (model_code_basis IS NULL OR model_code_basis IN
                                     ('candidate_title_confirmed', 'source_only', 'junk', 'title_only', 'numeric_only')),
    model_version     TEXT        CHECK (model_version IS NULL OR char_length(model_version) <= 60),
    family            JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(family) = 'object'),
    configuration     JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(configuration) = 'object'),
    variant_axes      JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(variant_axes) = 'object'),
    variants          JSONB       NOT NULL DEFAULT '[]'::jsonb
                                  CHECK (jsonb_typeof(variants) = 'array' AND jsonb_array_length(variants) <= 60),
    source_codes      JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(source_codes) = 'object'),
    gtins             TEXT[]      NOT NULL DEFAULT '{}' CHECK (cardinality(gtins) <= 60),
    compatibility     JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(compatibility) = 'object'),
    uncertainties     TEXT[]      NOT NULL DEFAULT '{}' CHECK (cardinality(uncertainties) <= 40),
    evidence          JSONB       NOT NULL DEFAULT '{}'::jsonb
                                  CHECK (jsonb_typeof(evidence) = 'object' AND pg_column_size(evidence) <= 8192),
    resolver_version  SMALLINT    NOT NULL CHECK (resolver_version >= 1),
    observed_at       TIMESTAMPTZ NOT NULL,
    written_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (source, external_id),
    CONSTRAINT source_product_identity_gtins_valid CHECK (
        array_to_string(gtins, ',') ~ '^([0-9]{14}(,[0-9]{14})*)?$'
    )
);
CREATE INDEX source_product_identity_model_idx
    ON source_product_identity (model_code) WHERE model_code IS NOT NULL;
CREATE INDEX source_product_identity_gtins_idx
    ON source_product_identity USING gin (gtins);
CREATE INDEX source_product_identity_version_idx
    ON source_product_identity (source, resolver_version);

-- ---------------------------------------------------------------------------
-- 0148 (karar 0301): KAYNAK URUN ACIKLAMASI (NORMALIZE GORUNUM; HAM METIN SNAPSHOT'TA KALIR)
-- ---------------------------------------------------------------------------
-- Tam metin: migrations/0148_source_product_description.sql.
CREATE TABLE source_product_description (
    source              TEXT        NOT NULL CHECK (source ~ '^[a-z][a-z0-9_]{1,39}$'),
    external_id         TEXT        NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 100),
    snapshot_id         BIGINT      CHECK (snapshot_id IS NULL OR snapshot_id > 0),
    status              TEXT        NOT NULL CHECK (status IN ('normalized', 'empty')),
    raw_hash            CHAR(64)    CHECK (raw_hash IS NULL OR raw_hash ~ '^[0-9a-f]{64}$'),
    raw_chars           INTEGER     NOT NULL CHECK (raw_chars >= 0),
    language            TEXT        NOT NULL CHECK (language IN ('tr', 'en', 'mixed', 'unknown')),
    normalized_text     TEXT        NOT NULL CHECK (char_length(normalized_text) <= 16000),
    blocks              JSONB       NOT NULL DEFAULT '[]'::jsonb
                                    CHECK (jsonb_typeof(blocks) = 'array' AND jsonb_array_length(blocks) <= 600),
    removed             JSONB       NOT NULL DEFAULT '[]'::jsonb
                                    CHECK (jsonb_typeof(removed) = 'array' AND jsonb_array_length(removed) <= 600),
    facts               JSONB       NOT NULL DEFAULT '{}'::jsonb
                                    CHECK (jsonb_typeof(facts) = 'object' AND pg_column_size(facts) <= 65536),
    metrics             JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metrics) = 'object'),
    coverage            JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(coverage) = 'object'),
    flags               TEXT[]      NOT NULL DEFAULT '{}' CHECK (cardinality(flags) <= 20),
    consistency         JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(consistency) = 'object'),
    verification        TEXT        NOT NULL DEFAULT 'unverified' CHECK (verification = 'unverified'),
    normalizer_version  SMALLINT    NOT NULL CHECK (normalizer_version >= 1),
    observed_at         TIMESTAMPTZ NOT NULL,
    written_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (source, external_id),
    CONSTRAINT source_product_description_empty_shape CHECK (
        (status = 'empty') = (raw_hash IS NULL AND raw_chars = 0 AND normalized_text = '')
    )
);
CREATE INDEX source_product_description_version_idx
    ON source_product_description (source, normalizer_version);

-- ---------------------------------------------------------------------------
-- 0157 (karar 0323): HARICI (KATALOG DISI) CANLI ALISVERIS CIKIS KAYDI
-- ---------------------------------------------------------------------------
-- Tam metin: migrations/0149_external_click.sql. `click` ve `offer` degismez; sahte offer_id uretilmez.
-- Saklanmaz: tam URL, baslik, arama metni, saglayici belirteci, API anahtari, ham urun verisi.
-- arilla_app: SELECT/INSERT; UPDATE yalniz user_id (hesap silinince kimliksizlestirme); DELETE/TRUNCATE yok.
CREATE TABLE external_click (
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
CREATE INDEX external_click_session_idx ON external_click (session_id, created_at DESC);
CREATE INDEX external_click_time_idx ON external_click (created_at DESC);
CREATE INDEX external_click_user_idx ON external_click (user_id) WHERE user_id IS NOT NULL;

-- 0158 (karar 0325): external_click 90 GUN SAKLAMA. Tam metin: migrations/0158_external_click_retention.sql.
-- SECURITY DEFINER istisnasi (ADR 0021 kalibi): esik (90 gun) islevin ICINDE sabittir; EXECUTE yalniz arilla_app.
CREATE OR REPLACE FUNCTION purge_external_click(p_limit integer) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    deleted integer;
BEGIN
    IF p_limit IS NULL OR p_limit < 1 OR p_limit > 10000 THEN
        RAISE EXCEPTION 'purge_external_click: p_limit 1..10000 olmali' USING ERRCODE = '22023';
    END IF;
    WITH doomed AS (
        SELECT id FROM public.external_click
         WHERE created_at < now() - interval '90 days'
         ORDER BY created_at LIMIT p_limit FOR UPDATE SKIP LOCKED
    )
    DELETE FROM public.external_click e USING doomed WHERE e.id = doomed.id;
    GET DIAGNOSTICS deleted = ROW_COUNT;
    RETURN deleted;
END
$$;
REVOKE ALL ON FUNCTION purge_external_click(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_external_click(integer) TO arilla_app;

-- 0160 (karar 0359): tematik vitrinler. Tam metin: migrations/0160_trend_showcase.sql.
-- 0160 — Tematik vitrinler (karar 0359): vitrin = `trend_term(kind='theme')`, üyelik = `trend_term_link`.
--
-- YALNIZCA EKLEME. İkinci bir koleksiyon sistemi yoktur; koleksiyon ve ürün kopyalanmaz. Yeni kolonlar:
-- yayın durumu, yayın penceresi, arşiv, vitrin içi sıra ve tek satırlık görünür-vitrin sınırı.
-- Yeni ve mevcut her tema TASLAK başlar (`showcase_published = FALSE`); tema etiketi olarak davranışı
-- (kart üst satırı, sınıflandırma) değişmez. Eski kod bu kolonları okumaz ve yazmaz (kural 14).
-- Geri alma: önce kod; kolonlar kullanılmadan kalır.

ALTER TABLE trend_term
    ADD COLUMN IF NOT EXISTS showcase_published   BOOLEAN     NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS showcase_from        TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS showcase_until       TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS showcase_archived_at TIMESTAMPTZ;

ALTER TABLE trend_term
    ADD CONSTRAINT trend_term_showcase_theme_only CHECK (
        kind = 'theme'
        OR (NOT showcase_published AND showcase_from IS NULL AND showcase_until IS NULL
            AND showcase_archived_at IS NULL)),
    ADD CONSTRAINT trend_term_showcase_window CHECK (
        showcase_from IS NULL OR showcase_until IS NULL OR showcase_from < showcase_until),
    ADD CONSTRAINT trend_term_showcase_archived CHECK (
        showcase_archived_at IS NULL OR NOT showcase_published);

GRANT UPDATE (showcase_published, showcase_from, showcase_until, showcase_archived_at)
    ON trend_term TO arilla_app;

-- Vitrin içi sıra; NULL = sıra verilmemiş (koleksiyonun genel `trend.sort_order` sırası).
ALTER TABLE trend_term_link
    ADD COLUMN IF NOT EXISTS showcase_position INTEGER
        CONSTRAINT trend_term_link_showcase_position_check
        CHECK (showcase_position IS NULL OR (showcase_position >= 0 AND kind = 'theme'));

GRANT UPDATE (showcase_position) ON trend_term_link TO arilla_app;

-- Aynı anda öne çıkarılan vitrin sayısı (tek satır).
CREATE TABLE IF NOT EXISTS trend_showcase_setting (
    id          BOOLEAN     PRIMARY KEY DEFAULT TRUE CHECK (id),
    max_visible INTEGER     NOT NULL DEFAULT 3 CHECK (max_visible BETWEEN 0 AND 10),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE trend_showcase_setting IS 'Trendler sayfasında aynı anda gösterilen tematik vitrin sayısı. Karar 0359.';

REVOKE DELETE, TRUNCATE ON trend_showcase_setting FROM arilla_app;

-- YONETIM OZET ISTATISTIKLERI (0164, karar 0368)
CREATE TABLE IF NOT EXISTS admin_stat_snapshot (
    key         TEXT        PRIMARY KEY,
    payload     JSONB       NOT NULL,
    -- Start of the computation: relative windows ("last 24 hours") refer to this moment.
    computed_at TIMESTAMPTZ NOT NULL,
    duration_ms INTEGER     NOT NULL,
    CONSTRAINT admin_stat_snapshot_key_check CHECK (key ~ '^[a-z_]{1,40}$'),
    CONSTRAINT admin_stat_snapshot_duration_check CHECK (duration_ms >= 0)
);

-- ---------------------------------------------------------------------------
-- FIYATI DUSENLER (0166, karar 0379)
CREATE TABLE IF NOT EXISTS price_drop (
    offer_id        BIGINT      PRIMARY KEY REFERENCES offer(id) ON DELETE CASCADE,
    product_id      BIGINT      NOT NULL REFERENCES product(id) ON DELETE CASCADE,
    merchant_id     BIGINT      NOT NULL REFERENCES merchant(id) ON DELETE CASCADE,
    brand_id        BIGINT      REFERENCES brand(id) ON DELETE SET NULL,
    category_key    TEXT        NOT NULL,
    currency        CHAR(3)     NOT NULL,
    -- Minor units of `currency`; never compared across currencies.
    current_price   BIGINT      NOT NULL,
    reference_price BIGINT      NOT NULL,
    savings         BIGINT      NOT NULL,
    drop_bp         INTEGER     NOT NULL,
    -- 'previous': the last verified day before the drop; 'median': median of at least 7 verified
    -- days in the 30 days before the drop started.
    method          TEXT        NOT NULL,
    dropped_at      TIMESTAMPTZ NOT NULL,
    -- Latest verified observation of the current price.
    verified_at     TIMESTAMPTZ NOT NULL,
    -- [["YYYY-MM-DD", price], ...] verified days only, oldest first.
    spark           JSONB       NOT NULL,
    computed_at     TIMESTAMPTZ NOT NULL,
    CONSTRAINT price_drop_price_check CHECK (current_price > 0 AND current_price < reference_price),
    CONSTRAINT price_drop_savings_check CHECK (savings = reference_price - current_price),
    CONSTRAINT price_drop_bp_check CHECK (drop_bp BETWEEN 1500 AND 8500),
    CONSTRAINT price_drop_method_check CHECK (method IN ('previous', 'median', 'market')),
    CONSTRAINT price_drop_spark_check CHECK (jsonb_typeof(spark) = 'array')
);
CREATE INDEX IF NOT EXISTS price_drop_category_idx
    ON price_drop (currency, category_key, drop_bp DESC, offer_id);
CREATE INDEX IF NOT EXISTS price_drop_currency_idx
    ON price_drop (currency, drop_bp DESC, offer_id);
-- One card per product and currency.
CREATE UNIQUE INDEX IF NOT EXISTS price_drop_product_idx ON price_drop (product_id, currency);

-- ---------------------------------------------------------------------------
-- TOPLU KULLANIM ISTATISTIKLERI (0167, karar 0380)
CREATE TABLE IF NOT EXISTS report_metric_snapshot (
    period_kind        TEXT        NOT NULL,
    -- Europe/Istanbul calendar day; first day of the month; for 'total' the last day included
    -- in a count that starts at the first record.
    period_start       DATE        NOT NULL,
    metric             TEXT        NOT NULL,
    -- 'all'; by account role at computation time: 'external' (user) or 'staff'; 'guest' (no account).
    segment            TEXT        NOT NULL,
    value              BIGINT      NOT NULL,
    definition_version SMALLINT    NOT NULL,
    computed_at        TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (period_kind, period_start, metric, segment, definition_version),
    CONSTRAINT report_metric_snapshot_period_check CHECK (period_kind IN ('day', 'month', 'total')),
    CONSTRAINT report_metric_snapshot_metric_check CHECK (metric ~ '^[a-z_]{1,48}$'),
    CONSTRAINT report_metric_snapshot_segment_check CHECK (segment IN ('all', 'external', 'staff', 'guest')),
    CONSTRAINT report_metric_snapshot_value_check CHECK (value >= 0)
);

REVOKE UPDATE, DELETE, TRUNCATE ON report_metric_snapshot FROM arilla_app;

-- HESABIM LIGLERI (0168, karar 0381)
CREATE TABLE IF NOT EXISTS league_member (
    user_id      BIGINT      PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    joined_at    TIMESTAMPTZ NOT NULL,
    league       SMALLINT    NOT NULL DEFAULT 0 CHECK (league BETWEEN 0 AND 6),
    best_league  SMALLINT    NOT NULL DEFAULT 0 CHECK (best_league BETWEEN 0 AND 6),
    -- Son gosterilen haftalik sonuc; ayni mesaj ikinci kez gosterilmez.
    seen_week    DATE,
    -- Son uzlastirma ani ve haftalarin hangi hafta/kural icin kapatildigi (gereksiz tarama yapilmaz).
    reconciled_at TIMESTAMPTZ,
    settled_key   TEXT,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS league_event (
    id            BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id       BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    kind          TEXT        NOT NULL CHECK (kind IN ('research', 'save', 'alert', 'compare')),
    -- Kaynak olayin opak kimligi (or. `turn:<uuid>:<seq>`); ayni kaynak ikinci kez yazilmaz.
    source_key    TEXT        NOT NULL CHECK (char_length(source_key) BETWEEN 1 AND 120),
    -- Arastirmada niyet imzasinin ozeti, urun isleminde urun kimligi/ikilisi.
    dedupe_key    TEXT        NOT NULL CHECK (char_length(dedupe_key) BETWEEN 1 AND 600),
    product_ids   BIGINT[]    NOT NULL DEFAULT '{}',
    -- FALSE: ayni amacin ayni gun tekrari (aktif gun/sayac ve LP disinda).
    counted       BOOLEAN     NOT NULL DEFAULT TRUE,
    -- Gunluk LP hakki; tekil indeks gunluk ust siniri veritabaninda zorlar.
    slot          TEXT        CHECK (slot IN ('research_1', 'research_2', 'action')),
    lp            SMALLINT    NOT NULL CHECK (lp BETWEEN 0 AND 10),
    occurred_at   TIMESTAMPTZ NOT NULL,
    day           DATE        NOT NULL,
    week_start    DATE        NOT NULL,
    rules_version SMALLINT    NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT league_event_source UNIQUE (user_id, source_key),
    CONSTRAINT league_event_slot_lp CHECK ((slot IS NULL) = (lp = 0))
);
CREATE UNIQUE INDEX IF NOT EXISTS league_event_day_slot
    ON league_event (user_id, day, slot) WHERE slot IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS league_event_day_research
    ON league_event (user_id, day, dedupe_key) WHERE kind = 'research' AND counted;
-- Ayni urun (ya da ikili) omur boyu bir kez hak uretir.
CREATE UNIQUE INDEX IF NOT EXISTS league_event_action_once
    ON league_event (user_id, kind, dedupe_key) WHERE kind <> 'research';
CREATE INDEX IF NOT EXISTS league_event_week_idx ON league_event (user_id, week_start);

-- Karsilastirmanin kalici kaynagi: puan yazimi basarisiz olursa uzlastirma buradan telafi eder.
CREATE TABLE IF NOT EXISTS league_comparison (
    id          BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    product_ids BIGINT[]    NOT NULL CHECK (cardinality(product_ids) BETWEEN 2 AND 3),
    day         DATE        NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT league_comparison_once UNIQUE (user_id, day, product_ids)
);
CREATE INDEX IF NOT EXISTS league_comparison_recent ON league_comparison (user_id, created_at);

CREATE TABLE IF NOT EXISTS league_week (
    user_id       BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    week_start    DATE        NOT NULL,
    league_before SMALLINT    NOT NULL CHECK (league_before BETWEEN 0 AND 6),
    league_after  SMALLINT    NOT NULL CHECK (league_after BETWEEN 0 AND 6),
    lp            SMALLINT    NOT NULL CHECK (lp BETWEEN 0 AND 70),
    active_days   SMALLINT    NOT NULL CHECK (active_days BETWEEN 0 AND 7),
    keep_lp       SMALLINT    NOT NULL,
    promote_lp    SMALLINT,
    promote_days  SMALLINT,
    outcome       TEXT        NOT NULL CHECK (outcome IN ('promoted', 'held', 'demoted', 'exempt')),
    peak          BOOLEAN     NOT NULL DEFAULT FALSE,
    rules_version SMALLINT    NOT NULL,
    -- Gec gelen kaynakla yeniden hesaplanirsa artar.
    revision      INTEGER     NOT NULL DEFAULT 1,
    settled_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, week_start)
);

CREATE TABLE IF NOT EXISTS league_badge (
    user_id    BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    league     SMALLINT    NOT NULL CHECK (league BETWEEN 0 AND 6),
    reached_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, league)
);

-- Kaynak hareketi ve rozet eklenir, uygulama rolu degistiremez/silemez.
REVOKE UPDATE, DELETE, TRUNCATE ON league_event FROM arilla_app;
REVOKE UPDATE, DELETE, TRUNCATE ON league_badge FROM arilla_app;

-- MANIPUAN (0169, karar 0375)
ALTER TABLE league_event ADD COLUMN IF NOT EXISTS flavor TEXT
    CHECK (flavor IN ('text', 'image', 'link'));

CREATE TABLE IF NOT EXISTS mp_member (
    user_id     BIGINT      PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    joined_at   TIMESTAMPTZ NOT NULL,
    synced_at   TIMESTAMPTZ,
    -- Kapatilan son bildirimin defter kimligi.
    seen_ledger BIGINT      NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS mp_ledger (
    id         BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    -- Ayni hak ikinci kez odenmez: or. `once:first_save`, `daily:2026-01-02:research_1`.
    award_key  TEXT        NOT NULL CHECK (char_length(award_key) BETWEEN 1 AND 120),
    category   TEXT        NOT NULL CHECK (category IN
                   ('one_time', 'daily', 'streak', 'contribution', 'achievement', 'invite', 'purchase',
                    'spend', 'reversal')),
    amount     INTEGER     NOT NULL CHECK (amount <> 0),
    day        DATE        NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT mp_ledger_award UNIQUE (user_id, award_key),
    CONSTRAINT mp_ledger_sign CHECK ((category IN ('spend', 'reversal')) = (amount < 0))
);
CREATE INDEX IF NOT EXISTS mp_ledger_user_day ON mp_ledger (user_id, day);

CREATE TABLE IF NOT EXISTS mp_achievement (
    user_id     BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    key         TEXT        NOT NULL,
    unlocked_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, key)
);

REVOKE UPDATE, DELETE, TRUNCATE ON mp_ledger FROM arilla_app;
REVOKE UPDATE, DELETE, TRUNCATE ON mp_achievement FROM arilla_app;

-- MANIPUAN ASAMA 3 (0170, karar 0382)
-- Kullanicinin kazanamadigi aralik (MP kapali ya da salt okunur): bu araliktaki islem odenmez.
CREATE TABLE IF NOT EXISTS mp_pause (
    user_id     BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    paused_from TIMESTAMPTZ NOT NULL,
    paused_to   TIMESTAMPTZ,
    PRIMARY KEY (user_id, paused_from)
);
CREATE UNIQUE INDEX IF NOT EXISTS mp_pause_open ON mp_pause (user_id) WHERE paused_to IS NULL;

CREATE TABLE IF NOT EXISTS mp_report (
    id         BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    kind       TEXT        NOT NULL CHECK (kind IN ('match', 'price', 'link')),
    product_id BIGINT      NOT NULL REFERENCES product(id) ON DELETE CASCADE,
    status     TEXT        NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'approved', 'duplicate', 'rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at TIMESTAMPTZ,
    decided_by BIGINT      REFERENCES app_user(id) ON DELETE SET NULL,
    CONSTRAINT mp_report_once UNIQUE (user_id, kind, product_id),
    CONSTRAINT mp_report_decision CHECK ((status = 'pending') = (decided_at IS NULL))
);
CREATE INDEX IF NOT EXISTS mp_report_status ON mp_report (status, created_at);

CREATE TABLE IF NOT EXISTS mp_feedback_award (
    feedback_id BIGINT      PRIMARY KEY REFERENCES feedback(id) ON DELETE CASCADE,
    kind        TEXT        NOT NULL CHECK (kind IN ('detailed', 'feature', 'bug')),
    decided_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_by  BIGINT      REFERENCES app_user(id) ON DELETE SET NULL
);

-- Yonetimin durdurdugu davet: yeni adim odenmez, odenenler karsi kayitla geri alinir.
CREATE TABLE IF NOT EXISTS mp_invite_block (
    referral_id BIGINT      PRIMARY KEY REFERENCES referral(id) ON DELETE CASCADE,
    status      TEXT        NOT NULL CHECK (status IN ('review', 'cancelled')),
    reason      TEXT        NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 300),
    decided_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_by  BIGINT      REFERENCES app_user(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS mp_redemption (
    id           BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id      BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    amount       INTEGER     NOT NULL CHECK (amount > 0),
    status       TEXT        NOT NULL DEFAULT 'reserved'
                     CHECK (status IN ('reserved', 'fulfilled', 'released', 'unknown')),
    request_key  TEXT        NOT NULL CHECK (char_length(request_key) BETWEEN 8 AND 80),
    -- Saglayicidaki islem referansi; kod ya da hediye ceki numarasi TUTULMAZ.
    provider_ref TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT mp_redemption_request UNIQUE (user_id, request_key)

-- 0171 (karar 0385): izinli karsilastirma kaynagi verisi. price_point DEGILDIR.
CREATE TABLE IF NOT EXISTS market_product (
    id           BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source       TEXT        NOT NULL CHECK (source IN ('cimri')),
    external_id  TEXT        NOT NULL,
    url          TEXT        NOT NULL,
    name         TEXT        NOT NULL,
    brand        TEXT,
    category     TEXT,
    gtin         TEXT,
    image_urls   JSONB       NOT NULL DEFAULT '[]',
    attributes   JSONB       NOT NULL DEFAULT '[]',
    -- Filled only by a later matching step; never guessed at import.
    product_id   BIGINT      REFERENCES product(id) ON DELETE SET NULL,
    observed_at  TIMESTAMPTZ NOT NULL,
    imported_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (source, external_id)
);

-- Store offers as listed by the source at `observed_at`.
CREATE TABLE IF NOT EXISTS market_offer (
    market_product_id BIGINT      NOT NULL REFERENCES market_product(id) ON DELETE CASCADE,
    url               TEXT        NOT NULL,
    merchant_name     TEXT        NOT NULL,
    seller_name       TEXT,
    price             BIGINT      NOT NULL CHECK (price > 0),
    in_stock          BOOLEAN,
    item_condition    TEXT,
    observed_at       TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (market_product_id, url, observed_at)
);

-- `day` is when the source observed the price; `imported_at` is when we stored it.
-- First write wins: a later import never overwrites a stored day.
CREATE TABLE IF NOT EXISTS market_price_day (
    market_product_id BIGINT      NOT NULL REFERENCES market_product(id) ON DELETE CASCADE,
    day               DATE        NOT NULL,
    price             BIGINT      NOT NULL CHECK (price > 0),
    imported_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (market_product_id, day)
);

-- ---------------------------------------------------------------------------
-- KULLANIM RAPORLARI (0172, karar 0386)
CREATE TABLE IF NOT EXISTS admin_report (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    number             TEXT        NOT NULL UNIQUE,
    period_from        DATE        NOT NULL,
    period_to          DATE        NOT NULL,
    version            INTEGER     NOT NULL,
    definition_version SMALLINT    NOT NULL,
    generated_at       TIMESTAMPTZ NOT NULL,
    -- Account id of the generating admin; no foreign key so the report outlives the account.
    generated_by       BIGINT      NOT NULL,
    document           TEXT        NOT NULL,
    csv                TEXT        NOT NULL,
    sha256             TEXT        NOT NULL,
    CONSTRAINT admin_report_period_check CHECK (period_from <= period_to),
    CONSTRAINT admin_report_version_key UNIQUE (period_from, period_to, version),
    CONSTRAINT admin_report_sha256_check CHECK (sha256 ~ '^[0-9a-f]{64}$')
);

REVOKE UPDATE, DELETE, TRUNCATE ON admin_report FROM arilla_app;

-- ---------------------------------------------------------------------------
-- SUNUCU TOPLAYICISI (karar 0389, migration 0174)
-- ---------------------------------------------------------------------------
-- Product addresses known from store sitemaps: the local index demand is matched against.
CREATE TABLE IF NOT EXISTS crawl_url (
    source           TEXT        NOT NULL REFERENCES collection_source(source),
    external_id      TEXT        NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 200),
    url              TEXT        NOT NULL CHECK (char_length(url) <= 2048 AND url ~ '^https://'),
    -- Folded words from the address (and the title once read). Never user data.
    search_text      TEXT        NOT NULL,
    first_seen_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    next_fetch_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_fetched_at  TIMESTAMPTZ,
    last_outcome     TEXT,
    fail_count       SMALLINT    NOT NULL DEFAULT 0,
    -- Set when a user search matched this address; such rows are fetched first.
    demanded_at      TIMESTAMPTZ,
    -- Last values read, so a removed page can be reported as out of stock.
    last_title       TEXT,
    last_price_minor BIGINT      CHECK (last_price_minor IS NULL OR last_price_minor > 0),
    PRIMARY KEY (source, external_id)
);
CREATE INDEX IF NOT EXISTS crawl_url_due_idx ON crawl_url (source, next_fetch_at);
CREATE INDEX IF NOT EXISTS crawl_url_demanded_idx ON crawl_url (source, demanded_at)
    WHERE demanded_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS crawl_url_search_idx
    ON crawl_url USING gin (to_tsvector('simple', search_text));

CREATE TABLE IF NOT EXISTS crawl_store (
    source        TEXT        PRIMARY KEY REFERENCES collection_source(source),
    paused_until  TIMESTAMPTZ,
    pause_reason  TEXT,
    indexed_at    TIMESTAMPTZ,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A search the catalog could not answer. No user, session or IP is stored.
CREATE TABLE IF NOT EXISTS product_demand (
    id                 BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    query_key          TEXT        NOT NULL UNIQUE CHECK (char_length(query_key) BETWEEN 3 AND 120),
    status             TEXT        NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'queued', 'no_candidates')),
    request_count      INTEGER     NOT NULL DEFAULT 1 CHECK (request_count >= 1),
    matched_count      INTEGER     NOT NULL DEFAULT 0 CHECK (matched_count >= 0),
    first_requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_requested_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    processed_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS product_demand_pending_idx ON product_demand (id) WHERE status = 'pending';
