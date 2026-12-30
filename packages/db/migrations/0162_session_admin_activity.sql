-- kind: schema
-- 0162 - Yonetim oturumunun hareketsizlik saati normal site oturumundan ayrildi (karar 0361).
--
-- YALNIZCA EKLEME. `last_used_at` her dogrulanmis istekte yazildigi icin yonetim hareketsizligine
-- temel olamazdi. Bu kolon yalniz yonetim konsolundaki gercek kullanici etkilesimiyle yazilir.
-- NULL = giristen beri etkilesim yok; hesap `created_at` ile yapilir.
-- Geri alma: once kod; kolon zararsiz kalir.

ALTER TABLE session ADD COLUMN IF NOT EXISTS admin_last_active_at TIMESTAMPTZ;
