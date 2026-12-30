-- kind: data
-- 0163 — "knitted" kazak es anlamlisi degildir (karar 0364)
--
-- "knitted" (orme) bir yapim bicimidir, urun turu degil. 0107 onu "kazak" grubuna eklemisti; "kirmizi kazak"
-- aramasi orme sapka, elbise ve sus getiriyordu. Uretim orneklemi (20.000 "knitted" baslik, salt okunur):
-- 8.945'inde baska hicbir kazak sozu yok. Kazaklar "sweater", "pullover", "jumper" ile bulunmaya devam eder.
-- Yalniz sozluk satiri silinir; katalog verisine ve semaya dokunmaz. Geri alma: ayni satiri yeniden eklemek.

DELETE FROM lexicon WHERE kind = 'synonym' AND surface = 'knitted' AND normalized = 'kazak';
