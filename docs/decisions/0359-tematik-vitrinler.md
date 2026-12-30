# 0359 — Trendler'de tematik vitrinler

Durum: kabul (2026-12-30). 0316/0317'nin tema bölümü ve tekilleştirme kurallarının yerine geçer.
Kart tipografisi 0358'dedir; vitrin ortak kartları kullanır, `ThemeSection` yerini `ShowcaseSection`a bırakır.

## Karar

- **Vitrin = tema.** İkinci bir koleksiyon sistemi yoktur: `trend_term(kind='theme')` vitrindir,
  `trend_term_link` üyeliktir. Koleksiyon ve ürün kopyalanmaz.
- **Ek alanlar (0160, yalnız ekleme):** yayın durumu, yayın penceresi, arşiv, vitrin içi sıra
  (`showcase_position`) ve tek satırlık görünür vitrin sınırı (`trend_showcase_setting`, varsayılan 3).
  Yeni tema taslak başlar.
- **Görünme koşulu:** yayında + Europe/Istanbul gün penceresi içinde + tema görünür + en az bir kamuya
  açık koleksiyon. Sıra `trend_term.sort_order`; ilk N vitrin, vitrinde ilk 4 koleksiyon.
- **Çoklu üyelik:** bir koleksiyon kategorisinde, "Tüm koleksiyonlar"da ve birden çok vitrinde görünür.
  Yöneticinin sıra verdiği üyeler aynen başta kalır; sırasız olanlardan yukarıda zaten görünenler arkaya
  alınır, çıkarılmaz. Vitrini doldurmak için bağlı olmayan koleksiyon eklenmez.
- **Geçiş (0161):** bugün canlıda bölüm olarak görünen `ogrenci` teması yayınlanır; `sezonluk` dahil diğer
  temalar taslak kalır ve yönetimden açılır. `#trend-tema-ogrenci` çapası, koleksiyon adresleri, kapaklar ve
  ürün bağları değişmez. Editör sonradan kaldırdıysa yeniden çalıştırma açmaz.
- **Kart etiketi:** tema adı yalnız yayındaki vitrinden gelir; taslak ya da arşiv vitrin adı kamuya sızmaz.
- **Yönetim:** `/yonetim/trendler/vitrinler` (`trends.manage`, gerekçe, taze giriş, denetim kaydı).
  Üyelik, sınıflandırmanın tek yazım yolundan geçer (koleksiyon sahiplenilir, karar 0317).
- **Yerleşim (masaüstü):** 1 kart = başlık solda, geniş editoryal kart; 2 = geniş/dar; 3 = büyük + iki küçük;
  4 = dörtlü.
- **Yerleşim (telefon):** 1 = tam genişlik; 2 = iki eşit sütun; 3 = bir büyük, iki küçük; 4 = geniş/dar ve
  dar/geniş iki satır (tablette de).
- **Neden 4 kart:** yerleşimler 1–4 kart için tasarlandı ve en fazla 3 vitrinle sayfa uzunluğu sınırlı kalır;
  fazlası "Tüm koleksiyonlar"dadır. Sınır koddadır (`SHOWCASE_CARD_LIMIT`), yönetilebilir değildir.
- **Önizleme:** kamu sayfasının verisi ve modeliyle kurulur; yalnız önizlenen vitrin yayında sayılır.
  Yönetim, gösterilmeyen her üyenin nedenini yazar (yayında değil, uygun ürün yetersiz, takvim, kart sınırı).

## Gözle görülen davranış farkları

- Ortak bir koleksiyon birden çok vitrinde görünebilir.
- "Sezonda olan öne gelir" otomatik sırası kalktı; sıra yöneticinindir.
- Tema tekilleştirme önceliği (`dedupe_rank`) kamu sayfasında kullanılmaz; yönetim alanından kaldırıldı,
  kolon duruyor.
- Ana kategorilerden türeyen sekmeler ve mobil API değişmedi.

## Reddedilen alternatifler

- Ayrı `showcase` / `showcase_item` tabloları: temayla aynı ilişkiyi ikinci kez tutar, iki yerden yönetilir.
- Sınırı ortam değişkeni yapmak: değiştirmek dağıtım ister.
- Vitrin sırası için `trend_term_link.sort_order`: o alan koleksiyonun kendi sınıflandırma sırasıdır.

## Geri alma

Kod geri alınır; 0160 kolonları kullanılmadan kalır (kural 14). `TRENDS_TERM_READ` kapalıysa sayfa eski
sütunlardan türeyen Sezonluk ve Öğrencilere Özel bölümlerini gösterir (eski davranış).
