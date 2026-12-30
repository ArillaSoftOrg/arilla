-- kind: schema
-- 0165 - Oturumun gercek kimlik dogrulama ani (karar 0370).
--
-- YALNIZCA EKLEME. Mobil giris devri (karar 0345) mevcut bir web oturumundan yeni oturum acar;
-- `created_at` o anda "simdi" oldugu icin eski bir cerez "taze giris" kazanabiliyordu. Devirle
-- acilan oturum dogrulama anini kaynak oturumdan devralir. NULL = dogrulama `created_at` anindadir
-- (diger butun girisler). Oturum omru (`created_at`, `expires_at`) degismez.
-- Geri alma: once kod; kolon zararsiz kalir.

ALTER TABLE session ADD COLUMN IF NOT EXISTS authenticated_at TIMESTAMPTZ;
