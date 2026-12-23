-- kind: schema
-- 0141 — paylasim kapsami: baglanti yalnizca paylasim aninda var olan mesajlari gosterir (docs/decisions/0283)
--
-- `up_to_seq`: paylasilan son mesajin `chat_message.seq` degeri. Sahip sonradan mesaj eklese de
-- kamuya acik sayfa bu degerin otesini gostermez; kapsam yalnizca sahibin acik eylemiyle genisler.
-- Mevcut aktif ve iptal edilmis satirlar bugunku en yuksek `seq` ile doldurulur (bu andan sonra
-- eklenen mesajlar acik onay olmadan paylasima girmez). NULL = sinirsiz (yalniz eski kodun, bu
-- migration ile dagitim arasinda actigi satir icin gecici durum).
--
-- GERIYE UYUMLU: yalniz bos birakilabilir kolon eklenir. Geri alma: once kod; kolon zararsiz kalir.

ALTER TABLE conversation_share ADD COLUMN IF NOT EXISTS up_to_seq INTEGER;

UPDATE conversation_share cs
   SET up_to_seq = COALESCE(
       (SELECT max(m.seq) FROM chat_message m WHERE m.conversation_id = cs.conversation_id), 0)
 WHERE cs.up_to_seq IS NULL;

ALTER TABLE conversation_share
    ADD CONSTRAINT conversation_share_up_to_seq_check CHECK (up_to_seq IS NULL OR up_to_seq >= 0);
