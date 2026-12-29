# 0353 — Bölüm araması: "giyim" bir kelime değil, kategoridir

**Tarih:** 30 Aralık 2026 · **Durum:** taslak, üretim ölçümü bekliyor · **Migration:** yok ·
**Geri alma:** `SEARCH_TYPE_FIT=off` (karar 0351 ile ortak)

## Sorun

"giyim" araması adında "Giyim" geçen markaları ("Şule Giyim", "Giza Giyim") öne alıyor, "mobilya" ilk
sıralarda ıslak havlu gösteriyordu (30 Aralık, canlı site). Metin kapısı kelimeyi başlıkta, markada ya da
**kök** kategori adında arar; kök ad "Ev & Mobilya" olunca evdeki her ürün "mobilya" sayılır.
Karar 0351 ürün türlerini düzeltir ama bölüm adında başlıktaki kelimeyi yine kanıt sayar.

## Karar

1. Sorgunun tamamı alt dalları olan bir kategori adıysa ve sözlük onu ürün türü olarak tanımıyorsa sorgu
   **bölüm sorgusudur**. "Ayakkabı", "çanta" sözlükte türdür; davranışları değişmez. Elle liste yoktur.
2. Bölümdeki ürünler başlıkta kelime geçmese de aday olur ve önde gelir. Yalnız kelimeyle eşleşen ürün
   elenmez, arkaya iner.
3. "Ev & Mobilya" gibi birleşik ad, altında tam "Mobilya" düğümü varsa bölüm sayılmaz.
4. Aynı aileyi anlatan ikinci ağaç da bölümdür ("moda/kadin-giyim"); "Motosiklet Giyim" değildir.
5. "Kadın giyim" kitle ayrımı yapmayan ağaçta, metninde "kadın" geçen giyim ürününü de uygun sayar.
6. Anlamsal aday bölüm dışındaki bir kategorideyse eklenmez; kategorisi boşsa eklenir.

## Reddedilen alternatifler

- Mağaza ve marka adını metin eşleşmesinden çıkarmak: "Zara", "Madame Coco" aramalarını bozar.
- "Giyim" için özel kural: aynı hata her bölüm adında var.

## Bilinen sınırlar

- Yanlış kategorilenmiş ürün bölümün içinde kalır; bu karar kategori verisini düzeltmez.
- "Giyim ürünleri", "erkek kıyafet" gibi ağaçta adı olmayan ifadeler bölüm sayılmaz.
- Kategorisi boş, yalnız başlığıyla doğru olan ürün geriye iner.
