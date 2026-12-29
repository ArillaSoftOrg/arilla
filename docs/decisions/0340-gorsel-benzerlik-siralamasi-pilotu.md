# 0340 — Fotoğraf aramasında görsel benzerlik sırası (kategori pilotu)

## Karar

- Fotoğraflı turda metin aramasının adayları, katalogda toplu işle üretilmiş görsel vektörlerine
  (`jina-clip-v2`) göre yeniden sıralanır. Aday eklenmez, çıkarılmaz.
- Eşiği (0,75) geçenler öne alınır; altındakiler ve vektörü olmayanlar eski sırasında kalır. Tam ürün
  kademesi (0339) önce gelir. Fiyat sıralaması değişmez.
- Kullanıcı fotoğrafının vektörü `EmbeddingService` arkasında, hash ile cache'li üretilir; her deneme
  `api_usage`'a yazılır. Tek deneme, 6 sn sınırı, günlük tavan (varsayılan 300). Adaylarda hiç vektör
  yoksa fotoğraf sağlayıcıya gitmez. Hata metin sırasına düşer.
- Katalog tarafı kategori pilotudur: `python -m enrich --kind image --category <yol>`.
- İki bayrak birlikte gerekir ve varsayılan kapalıdır: `CHAT_IMAGE_RERANK=on`,
  `CHAT_IMAGE_RERANK_LEGAL_APPROVED=true`.

## Açma koşulu

Sohbet fotoğrafı rıza metni yalnız Google Gemini'yi anar. Fotoğrafın Jina'ya da gitmesi yeni bir
aktarımdır: rıza ve aydınlatma metni güncellenip hukuk onayı alınmadan üretimde açılmaz.

## Reddedilen alternatifler

- Tüm kataloğu vektörlemek: yalnız ham vektör yaklaşık 89 GB.
- Görsel en yakın komşuları adaylara eklemek: kapsam düşükken alakasız ürün getirir.
- Harici görsel arama servisi: KVKK ve maliyet belirsiz.
