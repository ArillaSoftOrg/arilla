-- kind: data
-- 0153 — Trendler: başlangıç tekilleştirme önceliği (karar 0317)
--
-- Bugünkü sayfa davranışını korur: Öğrencilere Özel teması Sezonluk'tan ÖNCE seçilir. Bu yalnızca
-- BAŞLANGIÇ VERİSİdir; kodda özel öğrenci önceliği yoktur. Diğer temalar varsayılan 100'de kalır.
-- Yeniden çalıştırma editörü EZMEZ: yalnız hâlâ varsayılandaki (100) ve editörün hiç öncelik
-- değişikliği yapmadığı (denetimde `trend_terms.priority` kaydı yok) terim güncellenir.
UPDATE trend_term t
   SET dedupe_rank = 10
 WHERE t.kind = 'theme'
   AND t.slug = 'ogrenci'
   AND t.dedupe_rank = 100
   AND NOT EXISTS (SELECT 1 FROM admin_audit_event e
                    WHERE e.action = 'trend_terms.priority' AND e.target_id = t.id::text);
