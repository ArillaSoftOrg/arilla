# 0260 — Türkçe→İngilizce ifade köprüsü (lexicon)

**Karar.** `lexicon` tablosuna, Türkçe ürün ifadesini katalogdaki İngilizce başlık ifadeleriyle
aynı `synonym` grubuna koyan satırlar eklenir. Kaynak `services/ingest/classify/data/phrase_bridge_tr_en.tsv`
(1.714 ifade). Yazım `python -m classify lexicon-glossary --phrases` ile, `--apply --manifest`
olmadan yalnız rapor; geri alma `--rollback MANIFEST`. Arama kodu değişmez.

**Gerekçe.** Katalogun %99,97'si AliExpress ve başlıkların %95,8'i salt İngilizce; sözlük yalnız 1.108
yüzey. Ölçüm: şampuan 17 / shampoo 1.084, led şerit 16 / led strip 1.124, su matarası 12 / water bottle 748
sonuç. Anlamsal arama kapsamı %0,6. Sorgu tarafında köprü, istek yolunda model çağrısı (değişmez kural 1)
gerektirmeden ve Türkçe kataloğu bozmadan açığı kapatır: Türkçe sorgu hem Türkçe hem İngilizce başlığı arar.

**Üretim ve doğrulama.** Türkçe kategori adı ve yerel katalog sözcüğü (4.335) → Gemini taslağı (tek seferlik,
~0,26 USD) → her İngilizce karşılık yayında %0,5 örneğinde sayıldı. Yalnız ≥5 başlıkta geçenler, çok anlamlı
olmayanlar ve Türkçe yazımı katalogda zaten bol geçmeyenler alındı (1.717 → 1.714 tekil). Çalışma anında
model çağrısı yoktur.

**Korumalar.** Var olan yüzey değişmez (`ON CONFLICT DO NOTHING`). Başka grupta olan İngilizce ifade
eklenmez. Birden çok Türkçe girdinin paylaştığı İngilizce ifade (belirsiz) düşer. İki gruba birden değen
Türkçe girdi atlanır. Çok anlamlı ve öznitelik terimleri dosyada yoktur.

**Reddedilen.** (1) 5 harfli kök biçimi: ifade bilgisini kaybeder. (2) Sorgu anı çeviri: değişmez kural 1.
(3) Başlık çevirisi: ayrı, kademeli aşama; bu karar onun yerine geçmez.
