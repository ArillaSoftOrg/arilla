-- kind: schema
-- 0137 — sohbet paylasim baglantisi (docs/decisions/0256)
--
-- Kullanici bir sohbetini salt okunur, herkese acik bir baglantiyla paylasir. Baglanti
-- `CHAT_SHARE_ENABLED` bayragi (varsayilan kapali) arkasinda kullanilir; bayrak kapaliyken tablo
-- bos kalir. `chat_message` degismez (append-only). Konusma silinince (90 gun saklama dahil)
-- CASCADE ile gider; baglanti iptal edilince `revoked_at` dolar ve sayfa 404 doner.
--
-- `token`: 16 rastgele bayt, base64url (22 karakter); kimlik DEGIL, yetkidir (capability URL).
-- Sahibe baglantiyi yeniden gosterebilmek icin duz saklanir; yalniz sunucuda okunur.
--
-- GERIYE UYUMLU: yalniz yeni tablo. Geri alma: once kod (bayrak kapali); tablo zararsiz kalir.

CREATE TABLE IF NOT EXISTS conversation_share (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID        NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
    user_id         BIGINT      NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    token           TEXT        NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at      TIMESTAMPTZ,
    CONSTRAINT conversation_share_token_unique UNIQUE (token),
    CONSTRAINT conversation_share_token_check CHECK (token ~ '^[A-Za-z0-9_-]{22}$')
);

-- Bir sohbet icin ayni anda tek aktif baglanti (olusturma idempotent).
CREATE UNIQUE INDEX IF NOT EXISTS conversation_share_active_idx
    ON conversation_share (conversation_id)
    WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS conversation_share_user_idx
    ON conversation_share (user_id, created_at DESC);
