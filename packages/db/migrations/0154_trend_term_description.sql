-- kind: schema
-- 0154 — Trendler: tema açıklaması `trend_term.description` (karar 0317)
--
-- YALNIZCA EKLEME: tek, boş olabilen kolon. `/trendler` tema şeridinin alt metni; slug'a bağlı sabit
-- metnin yerini alır. NULL = açıklama yok (arayüz boş alan çizmez). Boş metin saklanmaz: CHECK en az 1,
-- en çok 200 karakter ve baş/sonda boşluk yok ister; servis boşluğu kırpar, boşu NULL yapar.
-- Eski kod kolonu okumaz ve yazmaz (kural 14); geri alma: kolon kullanılmadan kalır.
ALTER TABLE trend_term
    ADD COLUMN IF NOT EXISTS description TEXT
        CONSTRAINT trend_term_description_check
        CHECK (description IS NULL
               OR (char_length(description) BETWEEN 1 AND 200 AND description = btrim(description)));

-- `arilla_app`: bu kolon da güncellenebilir (0149/0152'deki sütun yetkilerine ek).
GRANT UPDATE (description) ON trend_term TO arilla_app;
