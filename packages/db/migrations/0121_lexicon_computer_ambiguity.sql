-- kind: data
-- 0121 — "bilgisayar" ve "laptop" esanlam gruplarindaki belirsiz yuzeyler (0107 duzeltmesi)
--
-- Uretimde (29 Kasim 2026) "bilgisayar" aramasinin ilk 24 sonucunun hicbiri bilgisayar degildi:
-- bardak standi, ekmek sepeti, buat kutusu. 0107 "bilgisayar" grubuna tek kelime "desktop" ve
-- "pc" koymustu; AliExpress basliklarinda "desktop" cogunlukla "masaustu/tezgah ustu" (Desktop
-- Cup Holder), "PC" ise polikarbonat (PC Enclosure) anlamindadir. "laptop" grubundaki tek kelime
-- "notebook" da defter/ajanda basliklarini getiriyordu ("laptop" aramasinda ilk sonuclarin
-- yarisi). Bu uc yuzey gruplarindan cikarilir; "computer" ve "laptop" kalir.
--
-- Yalnizca 0107'nin yazdigi bicimdeki satirlar silinir (elle degistirilmis satir eslesmez).
-- Turkce "masaustu bilgisayar" bicimleri "bilgisayar" grubuna eklenir: aksi halde "masaustu"
-- hicbir Ingilizce basliga eslesmeyen ayri bir slot olur. Filtre uretmez, katalog verisine
-- dokunmaz; sozluk onbellegi (LEXICON_CACHE_TTL_MS, 5 dk) yeniden baslatmadan tazelenir.
-- Geri alma: silinen uc satiri 0107'deki degerleriyle yeniden eklemek.

DELETE FROM lexicon
WHERE kind = 'synonym'
  AND (
        (surface IN ('desktop', 'pc') AND normalized = 'bilgisayar')
     OR (surface = 'notebook' AND normalized = 'laptop')
  );

INSERT INTO lexicon (kind, surface, normalized) VALUES
    ('synonym', 'masaüstü bilgisayar', 'bilgisayar'),
    ('synonym', 'masaüstü bilgisayarı', 'bilgisayar'),
    ('synonym', 'desktop computer', 'bilgisayar')
ON CONFLICT (kind, surface) DO NOTHING;
