-- kind: schema
-- 0173 - docs/decisions/0387. `user_consent.kind` CHECK'ine `adult_declaration` (ManiPuan 18+
-- beyani; riza DEGIL, dogrulama yapilmaz) ve `ai_chat` (mobil yapay zeka izni) eklenir.
-- Yalnizca CHECK genisletme: mevcut satirlar ve kod degismeden calisir. Geri alma: bu tur
-- satirlari silindikten sonra CHECK 0063 listesine dondurulur.

ALTER TABLE user_consent DROP CONSTRAINT IF EXISTS user_consent_kind_check;
ALTER TABLE user_consent ADD CONSTRAINT user_consent_kind_check
    CHECK (kind IN (
        'browsing_history', 'marketing_email', 'personalization', 'public_discovery',
        'cookie_functional', 'cookie_analytics', 'cookie_marketing',
        'privacy_notice', 'chat_image', 'adult_declaration', 'ai_chat'
    ));
