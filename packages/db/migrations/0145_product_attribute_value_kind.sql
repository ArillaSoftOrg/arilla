-- kind: schema
-- 0145 — `product_attribute`: sayi anlamlari ayri (`value_kind`) ve alternatif degerler (karar 0293)
--
-- YALNIZCA EKLEME (kolonlar + kisitlar). 0144'te "50 Hz / 60 Hz" gibi ALTERNATIF degerler yanlislikla
-- surekli aralik gibi saklanabiliyordu. `value_kind`: exact | range | alternatives | min | max | text
-- | boolean | list. Alternatifler `value_alternatives` (sirali, en az 2) icinde tutulur ve `value_number`
-- bos kalir; aralik `value_number..value_number_max`, alt/ust sinir `bound`.
--
-- `value_kind` NULL kabul eder (kural 14: eski kod kolonsuz yazabilir); yeni kod HER ZAMAN yazar.
-- Mevcut satirlar (0144, 31 referans urun) kolonlardan tureyerek doldurulur; yeniden normalizasyon
-- (`python -m attributes apply`) alternatifleri duzeltir. Tablo kucuktur; ek kopya/yeniden yazim yok.
-- Geri alma: once kod; kolonlar zararsiz kalir.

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
