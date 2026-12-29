-- kind: data
-- 0159 — sozlukte karsiligi olmayan urun turu adlari (karar 0351, 0087/0106 kalibi)
--
-- Uretimde (29 Aralik 2026) "yün kumaş" ve "ahşap kitaplık" tek dogru urun getirmedi, "gri yün palto"
-- hic palto gostermedi: katalog basliklari cogunlukla Ingilizcedir ve bu adlarin karsiligi yoktu. Tur
-- denetimi de basligin sattigi seyi ("Wool Fabric for Coat") bu gruplardan tanir.
-- "keten" karsiliksizken "kitten" basliklarina benzerlikle esleniyordu ("keten perde").
-- "palto" ayri gruptur: "ceket" grubuna eklemek butun ceket/kaban aramalarini 2-3 sn uzatiyordu
-- (uretimde olculdu). Filtre uretmez, katalog verisine dokunmaz. Yalnizca ekleme; ON CONFLICT DO NOTHING elle eklenmis satiri ezmez.

INSERT INTO lexicon (kind, surface, normalized) VALUES
    ('synonym', 'palto', 'palto'),
    ('synonym', 'paltosu', 'palto'),
    ('synonym', 'overcoat', 'palto'),
    ('synonym', 'kumaş', 'kumas'),
    ('synonym', 'kumaşı', 'kumas'),
    ('synonym', 'kumaşlar', 'kumas'),
    ('synonym', 'fabric', 'kumas'),
    ('synonym', 'fabrics', 'kumas'),
    ('synonym', 'kitaplık', 'kitaplik'),
    ('synonym', 'kitaplığı', 'kitaplik'),
    ('synonym', 'bookshelf', 'kitaplik'),
    ('synonym', 'bookcase', 'kitaplik'),
    ('synonym', 'kartuş', 'kartus'),
    ('synonym', 'kartuşu', 'kartus'),
    ('synonym', 'cartridge', 'kartus'),
    ('synonym', 'cartridges', 'kartus'),
    ('synonym', 'keten', 'keten'),
    ('synonym', 'linen', 'keten')
ON CONFLICT (kind, surface) DO NOTHING;
