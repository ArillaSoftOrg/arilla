# 0358 - Trendler: nihai kart tipografisi, bilgi satırı ve detay uyumu

**Durum:** Kabul edildi (ürün sahibi, 30 Aralık 2026; "D: ManiCepte Editorial" hiyerarşisi temel alındı,
koleksiyon başlıklarında italik kullanılmaması istendi). Yalnız `/trendler` listesi ve `/trendler/<slug>`
detayı. **İlişkili:** 0316 (editoryal tasarım), 0347 (koyu mat yüzey), #701 (satır hizası).

## Karar

1. **Koleksiyon başlıkları sans** (IBM Plex Sans), orta kalınlık (500), italik yok: büyük kart, küçük kart,
   "Tüm koleksiyonlar" kartı, detay başlığı ve ilgili koleksiyon kartları aynı ailede, farklı boyutta.
   Italik Instrument Serif **yalnız** sayfa başlığında ("Trendler") ve ana bölüm başlıklarında kalır
   (Öğrencilere Özel, Koleksiyondaki ürünler, Keşfetmeye devam et).
2. **Sıra:** kapak → başlık → bilgi satırı → açıklama. Bilgi satırı (`TrendMeta`) "kategori · ürün sayısı"
   tek satırdır; kategori yoksa yalnız ürün sayısı (etiket üretilmez). Yer yetmezse ürün sayısı bütün olarak
   alt satıra geçer ve ayırıcı nokta görünmez (nokta CSS'tir, `overflow: clip` ile satır başında kırpılır).
   Uzun kategori adı satır kırar; kesilmez, küçültülmez.
3. **Açıklama** `--ink-secondary`, mobilde en çok 3 satır (kırpılır; tam metin DOM'da). Küçük kartta tablet+
   16 px.
4. **Hizalama (#701):** kartta başlık artık kapağın hemen altındadır; etiketin başlıktan önce gelmediği
   için etiketli/etiketsiz kartta başlık kendiliğinden aynı çizgidedir ve subgrid gerekmez (kaldırıldı).
   İkili satırda iki kapak aynı yükseklikte kalır.
5. **Hover/odak:** hover'da yalnız başlık altı çizilir (kapak büyütme kaldırıldı); odak halkası kartın
   tamamında. Gölge, rozet, dekoratif çizgi, yeni renk yok.
6. **Telefon boşlukları:** başlık/açıklama/"Tüm koleksiyonlar"/sekme arası sıkılaştırıldı.

## Reddedilen

- **Ürün sayısının yanında koleksiyon simgesi:** 12 px'te okunmuyor, her karta ikinci bir öğe ekliyor;
  nokta ayırıcı zaten yeterli. Kullanılmadı (prototip karşılaştırması: `ikon-degerlendirme`).
- **Satır bazlı ortak izler (subgrid) ile başlık/açıklama hizası:** tek satırlı başlığın altında boşluk
  bırakıyordu; yeni sırada gerekmiyor.
- **Başlıkları kısaltma (line-clamp):** "kesilmesin" gereği; yalnız açıklama kırpılır.

## Sınır

Öğrencilere Özel bölümünün veri yapısı, yönetim paneli, sorguları ve bileşenleri (`ThemeSection`) ayrı
çalışmanın konusudur; bu işte DEĞİŞMEDİ. Bölüm yalnız paylaşılan kartların yeni tipografisini devralır.
Ortak `ProductCard` ve arama/sohbet/Keşfet yüzeyleri değişmedi.
