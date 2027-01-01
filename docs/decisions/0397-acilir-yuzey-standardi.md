# 0397 — Açılır yüzey standardı (Design System 2.0, 1. aşama)

## Karar

1. Kütüphane paneli ve paylaşım kartı tek görünümü kullanır (tablo: `docs/design.md` "Açılır
   yüzeyler").
2. Çöp simgesi varsayılan nötrdür; yalnız `(hover: hover)` cihazda fare üzerinde ve klavye odağında
   uyarı rengine döner.
3. Paylaşım kartının alt bağlantıları ikonlu satırdır. "Paylaşımı kapat" veri silmediği için nötrdür.
4. Paylaşım kartı kapanırken (Escape, "Kapat") odak karttaysa ya da boşa düştüyse açan düğmeye döner;
   başka yerdeyse (yazı kutusu) taşınmaz.

İçerik, işlem ve gezinme değişmedi; sunucu eylemlerine dokunulmadı.

## Kapsam dışı

Ürün işlemleri penceresi (PR #774 birleşince), menü çekmecesi (görünüm aynı kalır), yerel `select`
listeleri, tema düğmesi, fotoğraf izni balonu. Panelin alt denetimleri (arama, sayfa okları) ve
kategori hapları menü satırı değildir; dokunma ölçüleri erişilebilirlik aşamasındadır.

## Reddedilen

- Çöp simgesini her zaman kırmızı göstermek: on satırda on kırmızı simge listeyi uyarıya çevirir.
- `role="menu"` ve ok tuşu gezinmesi: içerik bağlantı, arama ve sayfalama taşır.

## 2. aşama: ürün işlemleri penceresi

Karttaki "⋯" penceresi aynı yüzeyi kullanır: 320 px, ikonlu 48 px satırlar, dışarı tıklayınca kapanma.
Pencere modal, işlemler ve telefondaki alt sayfa aynıdır. Alarm, benzer ürün, karşılaştırma ve süzgeç
görünümleri değişmedi. Kart üstü kalp düğmelerinin dokunma alanı 42 px'ten 44 px'e çıktı.
