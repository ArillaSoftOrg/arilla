-- kind: concurrent
-- Karar 0391. `/teklifler` yurt ici sekmesi (karar 0114) eslesmemis TRY teklifleri
-- `last_seen_at DESC, id DESC` sirasiyla okur. `offer_unmatched_recent_idx` (0067) para
-- birimini bilmez: en son gorulenler yurt disi teklifleri oldugunda, 25 TRY satiri bulana
-- kadar milyonlarca satir indeks taramasindan sonra elenir ve sayfa zaman asimina ugrar
-- (uretim EXPLAIN'i, 31 Aralik 2026).
--
-- Kosul sorgudaki sabitlerle birebir ayni (`o.currency = 'TRY'` metinde sabittir, parametre
-- degil); genel planla da eslesir. `in_stock` bilerek disarida: sik degisen bir kolon
-- indeks kosuluna girerse o degisimler HOT olamaz (karar 0185).
--
-- Geri alma: DROP INDEX CONCURRENTLY IF EXISTS offer_unmatched_try_recent_idx;
CREATE INDEX CONCURRENTLY IF NOT EXISTS offer_unmatched_try_recent_idx
  ON offer (last_seen_at DESC, id DESC)
  WHERE product_id IS NULL AND is_active AND currency = 'TRY';
