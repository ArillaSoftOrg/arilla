-- kind: data
-- 0178 — es anlamli OLMAYAN sozluk satirlari ayrilir ya da silinir (karar 0411)
--
-- Sozluk grubu iki yonlu genisler: sorgudaki kelime, gruptaki HER yuzeyi kabul eder. Bazi gruplar es anlam
-- degil "ilgili kelime" tutuyordu: "sutyen" boxer, "ipek" saten, "perde" surpriz kutu ("blind box"),
-- "anahtar" Ingiliz anahtari, "supurge" lastik temizleyici ("cleaner") getiriyordu (uretim orneklemi, salt
-- okunur). Yalniz sozluk satirlari degisir; katalog verisine ve semaya dokunmaz.
-- Geri alma: silinen satirlari eklemek, tasinanlarin `normalized` degerini eski haline getirmek.

-- 1) Genel ya da baska anlamli kelimeler silinir.
DELETE FROM lexicon WHERE kind = 'synonym' AND (surface, normalized) IN (
    ('cleaner', 'supurge'),
    ('protector', 'ekran-koruyucu'),
    ('conditioning', 'klima'),
    ('blind', 'perde'),
    ('kolu', 'kumanda'),
    ('rod', 'olta'),
    ('reel', 'olta'),
    ('anahtar', 'anahtar'),
    ('anahtarı', 'anahtar'),
    ('bolt', 'vida'),
    ('ssd', 'harddisk'),
    ('paspas', 'hali'),
    ('takım', 'takim-elbise'),
    ('tencere', 'tava'),
    ('boxer', 'ic-camasiri')
);

-- 2) Ayri urun ya da nitelik olanlar kendi grubuna tasinir (TR <-> EN karsiligi korunur).
UPDATE lexicon AS l SET normalized = m.target
FROM (VALUES
    ('saten', 'ipek', 'saten'),
    ('satin', 'ipek', 'saten'),
    ('jant', 'lastik', 'jant'),
    ('rim', 'lastik', 'jant'),
    ('wheel', 'lastik', 'jant'),
    ('nut', 'vida', 'somun'),
    ('somun', 'vida', 'somun'),
    ('sütyen', 'ic-camasiri', 'sutyen'),
    ('bra', 'ic-camasiri', 'sutyen'),
    ('külot', 'ic-camasiri', 'kulot'),
    ('panties', 'ic-camasiri', 'kulot'),
    ('briefs', 'ic-camasiri', 'kulot'),
    ('güneş gözlüğü', 'gozluk', 'gunes-gozlugu'),
    ('sunglasses', 'gozluk', 'gunes-gozlugu'),
    ('abiye', 'gelinlik', 'abiye'),
    ('evening dress', 'gelinlik', 'abiye'),
    ('kapüşonlu', 'sweatshirt', 'kapusonlu'),
    ('hooded', 'sweatshirt', 'kapusonlu'),
    ('ilkbahar', 'sonbahar', 'ilkbahar'),
    ('spring', 'sonbahar', 'ilkbahar'),
    ('vazo', 'saksi', 'vazo'),
    ('vase', 'saksi', 'vazo'),
    ('düzenleyici', 'raf', 'duzenleyici'),
    ('organizer', 'raf', 'duzenleyici'),
    ('kaykay', 'scooter', 'kaykay'),
    ('skateboard', 'scooter', 'kaykay'),
    ('paten', 'scooter', 'paten'),
    ('skates', 'scooter', 'paten'),
    ('lehim', 'kaynak', 'lehim'),
    ('soldering', 'kaynak', 'lehim')
) AS m(surface, source, target)
WHERE l.kind = 'synonym' AND l.surface = m.surface AND l.normalized = m.source;
