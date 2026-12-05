-- kind: schema
-- 0135 — Gratis ve Rossmann eklenti toplamasi kaynak politikasi (karar 0249)
--
-- Yalniz iki `collection_source` satiri ekler. Kaynaklar KAPALI gelir (`enabled=FALSE`).
-- GERIYE UYUMLU: eski kod satirlari okumaz.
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
