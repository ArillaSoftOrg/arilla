-- kind: data
-- 0175 — 0173 geri alinir (karar 0387): "parka" ve "puffer" mont grubundan cikar
--
-- Uretim olcumunde (salt okunur benchmark) mont sorgulari 4-7 sn'den 12-14 sn'ye cikti (sinir 15 sn), ilk 10
-- isabeti degismedi. Yalniz 0173'un ekledigi iki satir silinir; katalog verisine ve semaya dokunmaz.

DELETE FROM lexicon WHERE kind = 'synonym' AND surface IN ('parka', 'puffer') AND normalized = 'ceket';
