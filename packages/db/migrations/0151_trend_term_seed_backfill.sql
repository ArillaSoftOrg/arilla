-- kind: data
-- 0151 — Trendler: başlangıç terimleri ve deterministik geri doldurma (karar 0317, F1)
--
-- Tohum: 12 kategori (kararlaştırılan sıra ve sabit slug) ve 2 tema. `ON CONFLICT (slug) DO NOTHING`:
-- yeniden çalıştırma yönetici düzenlemelerini (etiket, sıra, gizleme) EZMEZ. Sıra aralıklıdır (10'ar)
-- ki araya terim eklenebilsin. Temalar: Sezonluk (10) ve Öğrencilere Özel (20): bugünkü sayfa
-- sırası (Sezonluk, sonra Öğrenci) korunur.
--
-- Geri doldurma: her koleksiyon için `trend_term_sync_legacy(id, 'migration')`. Yalnız SAHİPLENİLMEMİŞ
-- koleksiyonlara yazar; belirsiz atama yapmaz: moda/guzellik/ev-yasam → ana kategori, ogrenci → yalnız
-- tema üyeliği (ana kategori YOK), genel → ilişki yok, trend_type <> 'evergreen' → Sezonluk teması.
-- İkincil kategori ve diğer 9 kategori hiçbir koleksiyona atanmaz. Yeniden çalıştırma güvenlidir: editör
-- bir ilişkiyi eklediyse/sildiyse koleksiyon sahiplenilmiştir (0149) ve atlanır.
-- UYARI: sahip rolle (arilla, psql) elle yapılan ilişki değişikliği sahiplenme ÜRETMEZ; elle yapılıyorsa
-- aynı işlemde `trend_term_ownership` satırı da eklenmelidir.
--
-- Geri alma: veri eklenir, silinmez; eski kod bu satırlara bakmaz. Gerekirse yalnız
-- `source = 'migration'` ilişkileri silinebilir (editör değişikliği olmamıştır).

INSERT INTO trend_term (kind, slug, label, sort_order) VALUES
    ('category', 'moda-aksesuar',          'Moda & Aksesuar',           10),
    ('category', 'teknoloji-elektronik',   'Teknoloji & Elektronik',    20),
    ('category', 'ev-yasam',               'Ev & Yaşam',                30),
    ('category', 'guzellik-kisisel-bakim', 'Güzellik & Kişisel Bakım',  40),
    ('category', 'spor-outdoor',           'Spor & Outdoor',            50),
    ('category', 'hobi-eglence',           'Hobi & Eğlence',            60),
    ('category', 'kitap-kirtasiye',        'Kitap & Kırtasiye',         70),
    ('category', 'anne-bebek-cocuk',       'Anne, Bebek & Çocuk',       80),
    ('category', 'otomobil-motosiklet',    'Otomobil & Motosiklet',     90),
    ('category', 'evcil-hayvan',           'Evcil Hayvan',             100),
    ('category', 'yapi-market-bahce',      'Yapı Market & Bahçe',      110),
    ('category', 'supermarket-gida',       'Süpermarket & Gıda',       120),
    ('theme',    'sezonluk',               'Sezonluk',                  10),
    ('theme',    'ogrenci',                'Öğrencilere Özel',          20)
ON CONFLICT (slug) DO NOTHING;

SELECT trend_term_sync_legacy(id, 'migration') FROM trend ORDER BY id;
