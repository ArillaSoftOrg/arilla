-- kind: schema
-- 0150 — Trendler: eski `trend.category` / `trend_type` yazmalarının yeni ilişkilere yansıması
--        (karar 0317, F1)
--
-- YALNIZCA EKLEME. İki fonksiyon ve `trend` üzerinde iki tetikleyici; hiçbir tablo/kolon değişmez.
-- Eski yönetim ekranı F1–F2 boyunca yalnız `trend.category` ve `trend_type` yazar; bu tetikleyici o
-- yazmayı AYNI İŞLEMDE (AFTER ROW) `trend_term_link`'e yansıtır: işlem geri alınırsa ilişkiler de geri
-- alınır, eşzamanlı yazmalar `trend` satır kilidiyle sıralanır.
--
-- Eşleme (tek yer: `trend_term_legacy_desired`): moda → Moda & Aksesuar, guzellik → Güzellik & Kişisel
-- Bakım, ev-yasam → Ev & Yaşam (ana kategori); ogrenci → "ogrenci" teması (ana kategori YOK);
-- genel → hiçbiri; trend_type <> 'evergreen' → "sezonluk" teması. İkincil kategori ve yeni kategoriler
-- ASLA yazılmaz. Yalnızca `source IN ('migration','legacy_sync')` satırları yönetilir; `editor`
-- satırlarına ve SAHİPLENİLMİŞ koleksiyonlara (trend_term_ownership) dokunulmaz.
--
-- NEDEN SECURITY DEFINER (ADR 0021 kalıbı; kayıt: docs/decisions/0317 "SECURITY DEFINER istisnası"):
-- `trend_term_link` üzerindeki arilla_app yazması koleksiyonu sahiplenir (0149 tetikleyicisi
-- `current_user = 'arilla_app'` ister). Senkronizasyon, eski admin yazmasının `arilla_app` ile
-- gelmesine rağmen SAHİPLENME ÜRETMEMELİ; bu yüzden tetikleyici fonksiyonu sahip rolle (migration'ı
-- çalıştıran rol) koşar. Sertleştirme: search_path sabit, EXECUTE PUBLIC'ten alınır (arilla_app
-- dahil kimse doğrudan çağıramaz), gövde sabit SQL. `arilla_app` yetkileri daraltılırsa bu yol ses
-- çıkarmadan çalışmaya devam eder; kontrol listesi 0021'deki ile aynıdır ve `db:verify` yürütülür.
--
-- Hata davranışı: senkronizasyon hatası eski yazmayı da DÜŞÜRÜR (sessiz sapma olmaz). Beklenen hata
-- yolu yok (eksik terim = yazılacak ilişki yok; ana kategori çakışması ON CONFLICT DO NOTHING).
--
-- Geri alma: önce kod; tetikleyiciler zararsız kalır. İsteğe bağlı: DROP TRIGGER trend_term_sync_ins,
-- trend_term_sync_upd ON trend; DROP FUNCTION trend_term_sync_trigger(), trend_term_sync_legacy(bigint,
-- text), trend_term_legacy_desired(text, text) — veri (trend_term_link) silinmez.

CREATE OR REPLACE FUNCTION trend_term_legacy_desired(p_category TEXT, p_trend_type TEXT)
RETURNS TABLE (term_id BIGINT, kind TEXT, role TEXT)
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
    SELECT t.id, t.kind, 'primary'::text
      FROM trend_term t
     WHERE t.kind = 'category'
       AND t.slug = CASE p_category
                        WHEN 'moda' THEN 'moda-aksesuar'
                        WHEN 'guzellik' THEN 'guzellik-kisisel-bakim'
                        WHEN 'ev-yasam' THEN 'ev-yasam'
                    END
    UNION ALL
    SELECT t.id, t.kind, 'member'::text
      FROM trend_term t
     WHERE t.kind = 'theme' AND t.slug = 'ogrenci' AND p_category = 'ogrenci'
    UNION ALL
    SELECT t.id, t.kind, 'member'::text
      FROM trend_term t
     WHERE t.kind = 'theme' AND t.slug = 'sezonluk' AND p_trend_type <> 'evergreen'
$$;

CREATE OR REPLACE FUNCTION trend_term_sync_legacy(p_trend_id BIGINT, p_source TEXT) RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_category   TEXT;
    v_trend_type TEXT;
BEGIN
    IF p_source NOT IN ('migration', 'legacy_sync') THEN
        RAISE EXCEPTION 'trend_term_sync_legacy: gecersiz kaynak %', p_source;
    END IF;
    SELECT category, trend_type INTO v_category, v_trend_type FROM trend WHERE id = p_trend_id;
    IF NOT FOUND THEN
        RETURN;
    END IF;
    -- Editör devrettiyse (kalıcı kayıt) hiçbir şey yazılmaz ve silinmez.
    IF EXISTS (SELECT 1 FROM trend_term_ownership WHERE trend_id = p_trend_id) THEN
        RETURN;
    END IF;
    DELETE FROM trend_term_link l
     WHERE l.trend_id = p_trend_id
       AND l.source IN ('migration', 'legacy_sync')
       AND NOT EXISTS (SELECT 1
                         FROM trend_term_legacy_desired(v_category, v_trend_type) d
                        WHERE d.term_id = l.term_id AND d.role = l.role);
    INSERT INTO trend_term_link (trend_id, term_id, kind, role, source)
    SELECT p_trend_id, d.term_id, d.kind, d.role, p_source
      FROM trend_term_legacy_desired(v_category, v_trend_type) d
    ON CONFLICT DO NOTHING;
END
$$;

CREATE OR REPLACE FUNCTION trend_term_sync_trigger() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    PERFORM trend_term_sync_legacy(NEW.id, 'legacy_sync');
    RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION trend_term_legacy_desired(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION trend_term_sync_legacy(bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION trend_term_sync_trigger() FROM PUBLIC;

DROP TRIGGER IF EXISTS trend_term_sync_ins ON trend;
CREATE TRIGGER trend_term_sync_ins
    AFTER INSERT ON trend
    FOR EACH ROW EXECUTE FUNCTION trend_term_sync_trigger();

DROP TRIGGER IF EXISTS trend_term_sync_upd ON trend;
CREATE TRIGGER trend_term_sync_upd
    AFTER UPDATE OF category, trend_type ON trend
    FOR EACH ROW
    WHEN (OLD.category IS DISTINCT FROM NEW.category OR OLD.trend_type IS DISTINCT FROM NEW.trend_type)
    EXECUTE FUNCTION trend_term_sync_trigger();
