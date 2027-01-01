-- kind: schema
-- 0179 — urun fiyati satin alinabilir teklifin fiyatidir (karar 0412)
--
-- `product.min_price` stoga bakmiyordu: tukenmis ucuz teklif karta, trendlere ve listelere
-- tasiniyordu. Yeni kural: stokta -> stogu bilinmiyor -> tukenmis; grup icinde kargo dahil toplami
-- en dusuk (esitlikte guven, sonra kimlik) teklif. Yazilan tutar o teklifin KARGO HARIC fiyatidir.
--
-- Iki kucuk fonksiyon kuralin SQL'deki TEK tanimidir (ozet, arama, link aramasi, urun sayfasi,
-- Python fiyat isi). SET/STRICT yok: planlayici cagiran sorguya satir ici acar.
--
-- GERIYE UYUMLU: kolon degismez; `product_aggregate_values` imzasi ayni. Satirlar bu migration'da
-- yeniden HESAPLANMAZ; ozet yenileme (yazan islemler ve gece onarimi) yeni kurali uygular.
-- Geri alma: 0090'daki govdeyi geri yazan yeni bir migration + ayni urunlerde yeniden yenileme.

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
