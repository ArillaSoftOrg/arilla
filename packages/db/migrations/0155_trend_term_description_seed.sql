-- kind: data
-- 0155 — Trendler: Sezonluk ve Öğrenci tema açıklamalarının aktarımı (karar 0317)
--
-- Bugünkü sabit metinleri (`trend-copy.ts`) veriye taşır. Yeniden çalıştırma editörü EZMEZ ve bilinçli
-- kaldırmayı geri getirmez: yalnız açıklaması hâlâ NULL olan VE o terim için `trend_terms.description`
-- denetim kaydı hiç bulunmayan terim güncellenir (editör bir kez değiştirdi ya da kaldırdıysa kayıt vardır).
UPDATE trend_term t
   SET description = v.description
  FROM (VALUES
          ('sezonluk', 'Mevsime ve döneme göre seçilmiş koleksiyonlar.'),
          ('ogrenci',  'Kampüse, yurda ve yeni döneme hazırlık.')
       ) AS v(slug, description)
 WHERE t.kind = 'theme'
   AND t.slug = v.slug
   AND t.description IS NULL
   AND NOT EXISTS (SELECT 1 FROM admin_audit_event e
                    WHERE e.action = 'trend_terms.description' AND e.target_id = t.id::text);
