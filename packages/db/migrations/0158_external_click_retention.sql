-- kind: schema
-- 0158 — `external_click` saklama süresi: 90 gün, dar SECURITY DEFINER silme işlevi (karar 0325)
--
-- 0157 tabloyu YALNIZ EKLEME yaptı (arilla_app: SELECT/INSERT, UPDATE yalnız user_id, DELETE yok). Saklama süresi dolan
-- satırın silinmesi için uygulama rolüne tablo düzeyinde DELETE VERİLMEZ; bunun yerine tek amaçlı işlev:
--   purge_external_click(p_limit integer) -> integer
-- İşlev yalnız `created_at < now() - 90 gün` satırlarını siler. 90 gün işlevin İÇİNDE SABİTTİR (parametre değildir): uygulama
-- kodu ya da ele geçirilmiş bir uygulama kimliği eşiği kısaltıp taze kayıtları silemez; "yalnız ekleme" garantisi 90 gün
-- boyunca aynen korunur. Eşiği değiştirmek yeni bir migration ve karar ister.
--
-- NEDEN SECURITY DEFINER (ADR 0021 kalıbı; kayıt: docs/decisions/0325): arilla_app'e DELETE vermek, 90 günden taze
-- satırların da silinebilmesi demektir. İşlev sahibin (migration'ı çalıştıran rol) yetkisiyle koşar; sertleştirme:
--   * search_path sabit (pg_catalog, public, pg_temp), gövde sabit SQL, dinamik SQL yok;
--   * EXECUTE PUBLIC'ten alınır, yalnız arilla_app'e verilir (`db:verify` iki yönü de sınar);
--   * parti tavanı: bir çağrıda en çok 10.000 satır (p_limit 1..10000 dışı reddedilir);
--   * yalnız silinen satır sayısını döndürür, satır içeriği sızmaz.
-- `arilla_app` yetkileri daraltılırsa bu yol ses çıkarmadan çalışmaya devam eder; 0021 kontrol listesi geçerlidir.
--
-- Geriye uyumlu: yeni işlev; tablo ve veri DEĞİŞMEZ. Üretimde tablo bos olabilir (bayraklar kapalıysa); işlev bos tabloda 0 döner.
-- Geri alma: önce kod (cleanup-auth adımı hata verirse yalıtılmıştır, koşu `partial` yazar); sonra DROP FUNCTION purge_external_click(integer).

CREATE OR REPLACE FUNCTION purge_external_click(p_limit integer) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    deleted integer;
BEGIN
    IF p_limit IS NULL OR p_limit < 1 OR p_limit > 10000 THEN
        RAISE EXCEPTION 'purge_external_click: p_limit 1..10000 olmali' USING ERRCODE = '22023';
    END IF;
    WITH doomed AS (
        SELECT id
          FROM public.external_click
         WHERE created_at < now() - interval '90 days'
         ORDER BY created_at
         LIMIT p_limit
         FOR UPDATE SKIP LOCKED
    )
    DELETE FROM public.external_click e
     USING doomed
     WHERE e.id = doomed.id;
    GET DIAGNOSTICS deleted = ROW_COUNT;
    RETURN deleted;
END
$$;

COMMENT ON FUNCTION purge_external_click(integer) IS
    'SECURITY DEFINER istisnasi (karar 0325, ADR 0021 kalibi): external_click satirlarini YALNIZ 90 gunden eskiyse siler; esik sabit. EXECUTE yalniz arilla_app.';

REVOKE ALL ON FUNCTION purge_external_click(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_external_click(integer) TO arilla_app;
