# 0263 — Ana sayfa Trendler: editoryal başlık ve kart şeridi

**Karar.** `#trendler` bölümü ortalanmış, serif italik "Trendler" başlığı (40–72 px, `clamp`), "ManiCepte'de
öne çıkanlar" üst satırı, açıklama ve oval "Tüm trendleri keşfet" düğmesiyle açılır; bölüm altındaki "Tüm
trendleri gör" bağlantısı kalktı. Kartlar masaüstünde üç eşit sütun, dar ekranda sonraki kartın ucunun göründüğü
yatay şerittir (`HomeTrendsRail`: scroll-snap, swipe; taşma varsa masaüstü okları). `TrendCollectionCard`
`variant="editorial"` aldı: kapak 16:10 `cover` ile kartı doldurur, önizlemeler dairesel ve örtüşür, "+N ürün" ve
başlangıç fiyatı önizlemelerin yanında tek satır, açıklama iki satır yer ayırır (eşit yükseklik). `/trendler`
sayfası varsayılan varyantla değişmedi.

**Font.** Instrument Serif Italic (SIL OFL), `apps/web/public/fonts` altında depodan servis edilir (karar 0009:
CDN yok). Yalnız başlıkta; gövde IBM Plex Sans. Sunucu yedeği Georgia/serif.

**Değişmeyenler.** Trend verisi, admin yönetimi, yönlendirmeler, fiyat hesabı. "Günlük güncellenir" gibi
doğrulanmamış güncelleme ifadesi eklenmedi.

**Reddedilen.** Serif fontu Google Fonts'tan çekmek (KVKK, 0009); `/trendler` kartını da değiştirmek.
