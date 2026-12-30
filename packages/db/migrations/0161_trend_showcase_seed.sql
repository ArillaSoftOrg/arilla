-- kind: data
-- 0161 — Mevcut "Sezonluk" ve "Öğrencilere Özel" bölümlerinin vitrine taşınması (karar 0358).
--
-- Yalnız bugün sayfada bölüm olarak görünen iki tema yayınlanır (sıra: sort_order 10, 20). Koleksiyon, ürün, ilişki, slug,
-- kapak ve yayın durumu DEĞİŞMEZ. Yeniden çalıştırma editörü ezmez: temada herhangi bir vitrin denetim
-- kaydı varsa (ör. yayından kaldırılmışsa) dokunulmaz.
INSERT INTO trend_showcase_setting (id, max_visible) VALUES (TRUE, 3) ON CONFLICT (id) DO NOTHING;

UPDATE trend_term t
   SET showcase_published = TRUE, updated_at = now()
 WHERE t.kind = 'theme'
   AND t.slug IN ('sezonluk', 'ogrenci')
   AND NOT t.showcase_published
   AND t.showcase_archived_at IS NULL
   AND NOT EXISTS (SELECT 1 FROM admin_audit_event e
                    WHERE e.action LIKE 'trend_showcases.%' AND e.target_id = t.id::text);
