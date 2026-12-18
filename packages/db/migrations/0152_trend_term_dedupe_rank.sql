-- kind: schema
-- 0152 — Trendler: tema tekilleştirme önceliği `dedupe_rank` (karar 0317)
--
-- YALNIZCA EKLEME: tek kolon. `sort_order` sayfadaki bölüm/sekme sırasıdır; `dedupe_rank` ise bir
-- koleksiyon birden çok temadaysa HANGİ şeritte görüneceğini belirler. İkisi bağımsızdır.
-- Küçük sayı = yüksek öncelik. Eşitlikte `sort_order`, sonra `id` (deterministik; okuma yolu F3'te).
-- Varsayılan 100: hiçbir terim özel muamele görmez; başlangıç değerleri 0153'te (veri) verilir.
-- Kategorilerde de kolon vardır ama anlamlıdır yalnız temalarda (servis yalnız temaya yazar).
-- Eski kod kolonu okumaz ve yazmaz (kural 14); geri alma: kolon kullanılmadan kalır.
ALTER TABLE trend_term
    ADD COLUMN IF NOT EXISTS dedupe_rank INTEGER NOT NULL DEFAULT 100
        CONSTRAINT trend_term_dedupe_rank_check CHECK (dedupe_rank >= 0);

-- `arilla_app`: yalnız bu kolon da güncellenebilir (0149'daki sütun yetkilerine ek).
GRANT UPDATE (dedupe_rank) ON trend_term TO arilla_app;
