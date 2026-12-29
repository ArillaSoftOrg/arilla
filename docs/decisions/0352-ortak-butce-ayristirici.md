# 0352: Tüm arama yollarında tek (ortak) bütçe ayrıştırıcı

## Karar

Bütçe ifadeleri ("3000 altında", "3000 TL üstünde", "en fazla 5000", "5 bine kadar", "1000-2000 arası",
"bütçem 5000") tek yerde ayrıştırılır: `search/budget.ts` `parseBudget`. Katalog soru-cevabı (`clarification/extract.ts`),
katalog arama ayrıştırıcısı (`search/parse-query.ts`), link tercih metni, sohbet takip süzgeci (`live-followup.ts`) ve
canlı internet araması (`parseLiveRequestText`) aynı fonksiyonu çağırır. Kalıp kaynakları `search/price-patterns.ts` (arama
kalıpları) ve `clarification/price-language.ts` (konuşma dili) kalır; yeni bir ifade yalnız oralarda tanımlanır.

Değişmezler (testle kilitli: `budget.test.ts`, `price-patterns.test.ts`, `price-language.test.ts`):

- Fiyat ifadesi bağlaç sözcüğünün eklerinin tamamıyla tüketilir; ürün metninde "nda", "ndaki" gibi artık kalmaz.
  `parseBudget().text` girdinin yalnız fiyat aralıkları boşaltılmış hâlidir; ürün adı ve model numarası bire bir korunur.
- Ürün adındaki sayılar fiyat sayılmaz: sayı harf/rakam/nokta/virgüle bitişik olamaz ("s24 altı"), bağlaç sözcük sınırında
  biter ("altın", "altılı", "altlık"), para birimi yoksa tutar en az 100 TL olmalı ve ölçü birimiyle ("16 gb", "500 ml",
  "55 inç") ilişkili olmamalı. Kategoriye veya ürüne özel istisna YOKTUR.
- Anahtar sözcük kalıpları ("en fazla", "max", "bütçe") tutarın ardından fiyat bağlacı geliyorsa geri çekilir
  ("nike air max 600 altında": "max" ürün adı, bütçe "600 altında").
- "N TL'den ucuz/az" gibi ürün sözcüğüyle karışabilen ifadeler bilerek desteklenmez (tahmin yok).

## Gerekçe

2026-12-29 canlı testinde "İnternette 600 TL altında termos ara" SerpApi'ye `nda termos` olarak gitti: canlı yol yalnız
`extractPricePatterns`'i kullanıyordu ve `alt(?:ı|ında)` alternasyonu "altında"nın yalnız "altı" kısmını yakalıyordu.
Aynı sorun her kategoriyi etkiliyordu. Ayrıca canlı yolda "üstünde", "en fazla/en az", "kadar", "arası (ile)" desteklenmiyor,
bütçe kaybolurken fiyat sözcükleri sorguya karışıyordu; "22 altın bilezik" gibi adlar fiyat ("≤ 22 TL") sanılıyordu. Katalog yolu
"en az 16 gb" gibi ifadeyi de fiyat sanabiliyordu. Yedi ayrı yerde kopyalanmış kalıp ve yerel yamalar ("altında"->"altı",
harf uzatma) aynı hatayı farklı biçimlerde taşıyordu.

## Reddedilen alternatif

Yalnız regex düzeltmesi: canlı yol konuşma dili kalıplarını yine kullanamazdı ve yerel yamalar kalırdı. Kategoriye özel
düzeltme (ör. yalnız "termos"): sorun kategori değil ayrıştırma. Bütçeyi SerpApi sorgusuna yazmak: sağlayıcı bütçeye
güvenilmez (karar 0322), sunucu tarafı uygulama sürer.
