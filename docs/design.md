# Tasarım

## Tasarımın işi

Bu ürün bir vitrin değil, bir **karar aracı**. Kullanıcı buraya "güzel bir şey
göreyim" diye gelmiyor; elinde bir ürün var ve "bunun daha uygunu var mı"
sorusunun cevabını istiyor. Tasarımın tek görevi bu cevabı mümkün olan en az
adımda vermek.

Üç sonuç:

1. **İçerik ürün fotoğraflarıdır, arayüz değil.** Arayüz geri çekilir. Renkli
   kartlar, gradyanlar, dekoratif çerçeveler fotoğrafla yarışır.
2. **Fiyat farkı sayfanın kahramanıdır.** Cesaret buraya harcanır, başka yere değil.
3. **Mobil öncelikli.** Kullanıcı Instagram'dan geliyor, tek elle, ayaktayken.

## Marka karakteri (karar 0026)

Arilla'nın public yüzü beş sıfatla tarif edilir; her tasarım kararı bunlardan
birine dayanmalı:

- **Sade.** Arayüz geri çekilir, içerik (ürün fotoğrafı, fiyat) öne çıkar.
- **Nötr.** Siyah/beyaz/gri temel. Renk anlam taşır (tasarruf, uyarı, hata),
  süs değildir. Geniş dekoratif palet yok.
- **Modern alışveriş/keşif ürünü.** Arama önce gelir; yuvarlak ama abartısız
  yüzeyler, büyük dokunma hedefleri, az arayüz kalabalığı.
- **Editoryal ama işlevsel.** Büyük başlıklar ve geniş boşluklar okumayı
  yönlendirir; hiçbir editoryal öğe karar vermeyi yavaşlatmaz.
- **Güven veren, gösterişsiz.** Parıltı, gradyan, yüzen kartlar, ağır gölge
  yok. İddia değil olgu.

Dupe.com bir ürün/UX referansıdır (arama öncelikli akış, bol boşluk, güçlü
tipografi hiyerarşisi, nötr temel), kopyalanacak bir tasarım değildir. Onun
logosu, metinleri, görselleri, illüstrasyonları, sayfa geometrisi ve bileşen
stilleri kullanılmaz. Arilla kendi markası, fontu ve bileşenleriyle kalır.

## Tema

Varsayılan açık tema. Kullanıcının cihaz tercihi koyuysa koyu tema. Elle
seçim üst çubuktaki tema düğmesiyle yapılır ve cihaz tercihini geçersiz
kılar (karar 0092): `theme` çerezi → sunucu `<html data-theme>` yazar;
titreme, satır içi betik ve `localStorage` yoktur. Koyu değerler
`tokens.css`'te iki blokta (cihaz tercihi + elle seçim) aynıdır.

```css
:root { color-scheme: light dark; }
```

**İki tema da ilk günden tanımlıdır.** Sonradan eklemek her rengi baştan gözden
geçirmek anlamına gelir.

### Renk belirteçleri

Belirteçler **anlamsaldır** (rol adı taşır), sayfaya özgü renk tanımlanmaz.
Mevcut adlar korunur; yeni roller için yeni ad eklenir. Tek kaynak
`packages/ui/src/tokens.css`.

| Rol | Belirteç | Açık | Koyu |
| --- | --- | --- | --- |
| Sayfa zemini | `--paper` | `#FCFCFC` | `#0E0F11` |
| İnce/ikincil yüzey | `--surface` | `#F4F4F4` | `#17191C` |
| Yükseltilmiş yüzey | `--surface-raised` | `#FFFFFF` | `#1E2125` |
| Yüzey hover | `--surface-hover` | `#EBEBEB` | `#262A2F` |
| Birincil metin | `--ink` | `#0D0D0D` | `#F2F3F4` |
| İkincil metin | `--ink-secondary` | `#404040` | `#C9CDD1` |
| Soluk metin (meta) | `--ink-muted` | `#636363` | `#9BA0A6` |
| Kenarlık (ayırıcı) | `--line` | `#E5E5E5` | `#2A2E33` |
| Güçlü kenarlık (kontrol sınırı) | `--line-strong` | `#858585` | `#737982` |
| Birincil eylem zemini | `--accent` | `#0D0D0D` | `#F2F3F4` |
| Birincil eylem metni | `--accent-foreground` | `#FFFFFF` | `#16181D` |
| Birincil eylem hover | `--accent-hover` | `#2B2B2B` | `#D6D9DC` |
| Odak halkası | `--focus-ring-color` | `#0D0D0D` | `#F2F3F4` |
| Tasarruf / başarı | `--save` | `#1F6F4A` | `#4FBF8B` |
| `--save` üstü metin | `--on-save` | `#FFFFFF` | `#0E0F11` |
| Doğrulanmış veri kaynağı rozeti (0282) | `--verified` | `#1D6FD1` | `#5AA2F2` |
| Uyarı | `--warning` | `#8A5300` | `#E2A64A` |
| Hata / yıkıcı | `--alert` | `#A8321F` | `#E5705C` |
| Modal örtüsü | `--scrim` | `rgba(14,15,17,.45)` | `rgba(0,0,0,.6)` |
| Kullanım kartı zeminleri | `--tint-aqua` / `--tint-mist` / `--tint-warm` | `#F6F6F6` / `#F2F2F2` / `#EFEFEF` | `#1B1E21` / `#212428` / `#262A2F` |
| Görsel üstü örtü / işaret | `--media-scrim` / `--on-media` | `rgba(14,15,17,.38)` / `#FFFFFF` | aynı |
| Fotoğraf üstü üst çubuk örtüsü | `--media-scrim-strong` | `rgba(14,15,17,.6)` | aynı |
| Ürün fotoğrafı mat yüzeyi (0347) | `--media-mat` | `#F4F4F4` (`--surface`) | `#D7D9DA` |
| Kolaj karoları arası ayırıcı (0347) | `--media-mat-gap` | `#FFFFFF` (`--surface-raised`) | `#C4C7C9` |
| Ana eylem kutusu gölgesi | `--shadow-hero` / `--shadow-hero-focus` | yumuşak geniş yayılım | aynı |
| Footer zemini | `--footer-canvas` | `#F4F4F4` | `#17191C` |
| Footer kelime işareti | `--footer-wordmark-top` / `--footer-wordmark-bottom` / `--footer-wordmark-glow` | `rgba(134,204,92,.5)` → `#8FD13A`, parıltı `rgba(183,245,47,.22)` | `rgba(183,245,47,.45)` → `#B7F52F`, parıltı `rgba(183,245,47,.12)` |

**Koyu vurgu bölümü** (`/ortakliklar` "üç adım", karar 0192): editoryal sayfalar
ana yüzey belirteçlerini (`--paper`, `--surface`, `--surface-raised`) kullanır; tek
renkli blok iki temada da antrasit zemin + marka limonu vurgudur. `--warm-*` ve
`--teal-*` belirteçleri kullanılmadığı için kaldırıldı (0192).

| Rol | Belirteç | Açık | Koyu |
| --- | --- | --- | --- |
| Koyu vurgu bölümü zemini | `--feature-bg` | `#17191C` | `#1E2125` |
| `--feature-bg` üstü metin | `--feature-ink` | `#FFFFFF` | `#FFFFFF` |
| `--feature-bg` üstü soluk metin | `--feature-ink-muted` | `#C9CDD1` | `#C9CDD1` |
| `--feature-bg` üstü vurgu | `--feature-accent` | `#B7F52F` | `#B7F52F` |
| `--feature-bg` üstü ayırıcı | `--feature-line` | `#3A3F45` | `#3A3F45` |

Hesaplanmış kontrast: `--feature-bg` üzerinde `--feature-ink` 17.61:1 / 16.16:1,
`--feature-ink-muted` 11.02:1 / 10.11:1, `--feature-accent` (limon) 13.52:1 / 12.40:1
(açık / koyu). `--feature-line` dekoratif ayırıcıdır (~1.5–1.7:1). `--feature-*` ailesi
iki temada da koyu bir zemin üzerindedir, bu yüzden metin değerleri iki temada
aynıdır.

Koyu temada `--save`, `--warning` ve `--alert` açılır, yoksa koyu zeminde
okunmaz. `--scrim` metin rolü değildir, kontrastı ölçülmez; iki temada da
koyudur (açık bir örtü koyu temada içeriği beyaza boğardı) ve arkadaki
içeriği okunur bırakacak kadar saydamdır. Aynı hex değeri iki temada
kullanılmaz (tek istisna: `--accent` ailesi bilerek `--ink`'in ters rolüdür,
karar 0025).

**Kontrast (WCAG 2.2 AA, hesaplanmış):**

- Metin rolleri (`--ink`, `--ink-secondary`, `--ink-muted`, `--save`,
  `--warning`, `--alert`) `--paper`, `--surface` ve `--surface-raised`
  üzerinde en az **4.5:1** sağlar. En düşük değer: açık temada `--ink-muted`
  / `--surface` = 5.46:1 (karar 0191 nötr palet; `--surface-hover` üzerinde
  5.04:1). Kullanım kartı zeminlerinde (`--tint-*`) `--ink-muted` ≥ 5.22:1.
- `--line-strong` bu üç zeminde ve `--surface-hover` üzerinde en az **3:1**
  sağlar (en düşük: açık tema `--surface-hover` üzerinde 3.10:1, koyu tema
  `--surface-hover` üzerinde 3.29:1). Etkileşimli kontrolün sınırını tek
  başına belirten her kenarlık (`input`, ikincil buton, chip) bunu kullanır
  (WCAG 1.4.11) — kontrol hover'da `--surface-hover` dolgusu alsa da.
- `--line` (~1.1–1.4:1) yalnızca **dekoratif** ayırıcı ve statik yüzey
  kenarı içindir; bir kontrolün bulunabilirliği ona bağlı olamaz.
- `--accent-foreground` / `--accent-hover` ≥ 12:1.
- Footer dekoru (karar 0093, zemin 0192): metnin arkasında tek parıltı katmanı;
  en yoğun noktasında `--ink-muted` açık temada 5.20:1, koyu temada 5.01:1;
  `--ink-secondary` ≥ 8:1. Kelime işareti ve parlaması metnin altındaki
  metinsiz alanda, kontrast ölçülmez.

Yeni bir renk eklemek bu tabloya satır eklemek demektir; kontrast değeri
hesaplanmadan eklenmez.

Ürün fotoğrafları ve koyu tema için bkz. "Kutu modeli".

Kaçınılanlar: krem zemin + terracotta vurgu, kategori başına ayrı renk, marka
rengi olarak gradyan.

### Eylem renkleri (karar 0376)

| Renk | Eylemler |
| --- | --- |
| Dolu lime, siyah metin | Üst bardaki, mobil menüdeki ve e-posta formundaki "Giriş yap", "Hesap oluştur", ürün detayında mağazaya yönlendirme (ana ve mobil sabit düğme), ana sayfa arama ve sohbet gönder, `/mobil/giris` "Uygulamada devam et" (karar 0398) |
| Siyah/beyaz (`accent`) | Şifre sıfırlama ve kaydetme, e-posta ve telefon doğrulama, kod gönderme, fiyat alarmı onayı "Kur", diğer işlevsel onaylar |
| Nötr (`secondary`) | Google, Apple ve e-posta giriş seçenekleri, Kaydet, Paylaş, Vazgeç, "Fiyat alarmı kur", mağaza listesi düğmeleri |
| Yeşil (`--save`) | Gerçek tasarruf ve fiyat düşüşü, başarılı işlem durumları. Public sayfalarda düğme zemini değildir |

Lime yalnız zemindir: çerçeve, metin ya da tek başına çizgi olarak eylem işaretlemez (açık temada
zemine karşı ~1.3:1). Yeni bir lime eylem bu tabloya eklenmeden kullanılmaz. Yeşil
`Button variant="primary"` yalnız yönetim panelinde kalır.

`brand` düğmesi yüklenirken (`aria-busy`) yarı saydamlaşmaz: koyu lime tonunda tam opak kalır ve
etiketi okunur (~11:1). Diğer varyantların devre dışı görünümü değişmedi.

### Başarı ve tasarruf rengi (karar 0376, PR 6)

Yeşil metin ve simgede `--savings-ink` kullanılır (web; `--save` karşılığı). Renk tek başına bilgi
taşımaz: yanında metin, simge ya da yön sözcüğü bulunur.

| Durum | Görünüm |
| --- | --- |
| Tasarruf, fiyat düşüşü | Yeşil metin ve grafik işareti |
| Anket, geri bildirim, iletişim gönderildi | Yeşil onay işareti; başlık ve metin nötr |
| Sohbette "Ürün kaydedildi", "Fiyat alarmın aktif" | Bildirimde yeşil onay simgesi; metin nötr |
| Ürün sayfasında "Kaydedildi", "Alarm kuruldu" | Nötr düğmede yeşil onay simgesi, tam opak. Stok alarmında (siyah/beyaz düğme) simge durum satırında |
| Kaldırma, bilgi, hata, karşılaştırma seçimi | Yeşil değil |
| Fiyat artışı | Nötr (`--ink-secondary`); yön oku ve "yükseldi"/"arttı", tutar ve yüzde. Kırmızı yalnız hata ve silme içindir |

Fiyat geçmişi grafiğindeki en yüksek fiyat işareti (`--alert`) artış bildirimi değildir, değişmedi.
Karar 0372'nin "Son görülen fiyat" kuralları aynen geçerlidir; düşüşteki "↓ %N" karar 0399'dadır.

### Onay pencereleri (karar 0395)

Tek bileşen `ConfirmDialog` (`packages/ui`): yerel modal `<dialog>`, `alertdialog` rolü, başlık ve
açıklama bağlı. İçerik sırası: başlık, etkilenen öğe, açıklama, alanlar, hata, düğmeler. Solda
"Vazgeç" (`secondary`), sağda işlem; ikisi de oval ve en az 44 px. 480 px altında sığıyorsa yan yana,
sığmıyorsa alt alta ("Vazgeç" üstte). İlk odak her zaman "Vazgeç"tedir. Escape kapatır, işlem
sürerken kapatmaz; arka sayfa kaydırılmaz; kapanınca odak açan düğmeye döner.

| Onay | Düğme |
| --- | --- |
| Kalıcı silme (sohbet, geçmiş, hesap) | `Button variant="danger"`: dolu `--alert` |
| Diğer onaylar (oturum sonlandırma) | `accent`: siyah/beyaz |

Onay penceresinde lime kullanılmaz.

### Açılır yüzeyler (karar 0397)

Kütüphane paneli, paylaşım kartı ve ürün işlemleri penceresi. Ürün penceresi modal kalır (telefonda alt
sayfa); yalnız menü görünümü dışarı tıklayınca kapanır, form görünümleri yazılan kaybolmasın diye kapanmaz.

| Konu | Standart |
| --- | --- |
| Yüzey | `--surface-raised`, 1 px `--line`, `--shadow-md`, köşe `--radius-lg` |
| Genişlik | Kart 320 px, liste paneli 400 px; ikisi de en çok ekran eksi 32 px |
| Satır | En az 44 px (işlem satırı 48), köşe `--radius-md`, iç boşluk `--space-2` |
| İkon ve metin | 20 px ikon, `--space-3` ara, sola hizalı |
| Hover, odak, seçili | `--surface-hover`; `--focus-ring` (kırpan listede içe); `--selected-bg` |
| Kalıcı silme | Çöp simgesi varsayılan nötr; fare üzerinde ve klavye odağında `--alert`; dokunmatikte nötr |
| Kapanış | Escape ve dışarı tıklama; odak yüzeyin içindeyse açan düğmeye döner |

Yeni lime yoktur; içerik bağlantı ve düğme olduğu için `role="menu"` eklenmez. Olmayan menü
standart için oluşturulmaz.

### Rol belirteçleri (karar 0376)

`packages/ui/src/semantic.css` mevcut belirteçlere rol adı verir; yeni renk tanımlamaz ve yalnızca
web'de yüklenir. Yeni kod rol adını kullanır, mevcut kod aşamalı taşınır.

| Rol | Belirteç | Karşılığı |
| --- | --- | --- |
| Birincil eylem | `--action-bg`, `--action-ink`, `--action-bg-hover` | `--accent` ailesi |
| Marka eylemi | `--brand-action-bg`, `--brand-action-ink`, `--brand-action-bg-hover` | `--brand`, `--on-brand`, %86 karışım |
| Yapay zekâ ve seçili durum işareti | `--ai-bg`, `--ai-ink` | `--brand`, `--on-brand` |
| Sohbette sakin marka tonu | `--ai-tint` | `--brand` %12, `--surface-raised` |
| Tasarruf metni | `--savings-ink` | `--save` |
| Profil harfi | `--avatar-bg`, `--avatar-ink` | `--ink`, `--paper` |
| Kontrol yüksekliği | `--control-height`, `--control-height-lg` | 44px, 52px |

### Aktif gezinme ve seçili durum (karar 0384)

Aktif gezinme ve seçili öğe lime tonlu zemin, `--selected-ink` metin ve 600 ağırlık taşır; pasif öğe
ve hover nötrdür. Belirteçler `packages/ui/src/semantic.css` içindedir ve yalnız web'de yüklenir.

| Belirteç | Açık | Koyu |
| --- | --- | --- |
| `--selected-bg` | `#EBFCC5` | `#252F19` |
| `--selected-bg-hover` | `#E2F9AD` | `#2F3C1F` |
| `--selected-ink` | `#101010` | `#B5F522` |

| Durum | Görünüm |
| --- | --- |
| Hover (pasif) | Bileşenin nötr hover'ı |
| Seçili | `--selected-bg`, `--selected-ink`, 600 |
| Seçili + hover ya da basılı | `--selected-bg-hover` |
| Klavye odağı | Mevcut odak halkası; seçiliden bağımsız |
| Devre dışı | Mevcut soluk metin; seçili rengi almaz |
| `forced-colors` | Seçili etiket 2px alt çizgi alır |

Seçilebilir etiket `<span data-reserve-label={etiket}>` ile sarılır: kalın yazının genişliği önceden
ayrılır, seçim değişince komşular kaymaz. Trendler sekmeleri aynı işi kendi `data-label` kuralıyla
yapar. `--ai-tint` seçili durumda kullanılmaz. Açık temada parlak lime çizgi, çerçeve ya da metin
olmaz; koyu temada seçili yazı lime'dır. `aria-current`, `aria-selected`, `aria-pressed`,
`aria-checked` korunur. Yönetim paneli kapsam dışıdır; mobil uygulama aynı belirteçleri kullanır
(karar 0394).

Fiyatı Düşenler süzgeç formunda yalnız uygulanmış ve varsayılan dışı alan (marka, mağaza, en düşük ve
en yüksek fiyat, düşüş oranı, "Düşüş oranı" dışındaki sıralama) seçili görünümü alır. Değiştirilip
henüz uygulanmamış değer nötrdür; "Uygula" siyah/beyaz kalır. `forced-colors`'ta bu alanlar alt çizgi
yerine kalın çerçeveyle ayrılır.

## Yönetim paneli dili (karar 0419, Y4-C1)

- Anlam renkleri: `--status-ok` (başarı), `--status-error` (hata), `--status-warn` (uyarı), `--status-unknown`
  (bilinmiyor/denetlenemedi); hepsi mevcut belirteçlere takma addır. Renk her zaman metinle birlikte yazılır.
- Kompakt gösterge: `StatStrip`/`Stat`. Dağılım: `BarList`. Tavan doluluğu: `Meter`. Sayfa bölümü: `Block`
  (veri kaynağı ve kapsam başlıkta bir kez). Günlük sayılar: `BarChart`; dönem karşılaştırmalı eğri: `LineChart`.
- Menü grupları satır içi SVG simge taşır (`admin-icons.tsx`); ad her zaman yazılıdır.

## Tipografi

İki zorunlu kısıt:

**Tam Türkçe karakter desteği.** ı, İ, ğ, Ğ, ş, Ş, ç, ö, ü hepsi düzgün
çizilmeli. IBM Plex Sans bu testi geçiyor (karar 0009).

**Tabular rakam.** Ürün baştan sona fiyat gösteriyor; sabit genişlikli rakamı
olmayan bir aile yan yana duran fiyatları hizasız gösterir.

```
Aile:      IBM Plex Sans (depodan, değişken dosya — karar 0009)
Ağırlık:   400 (regular), 500 (medium), 600 (semibold — yalnızca display/h1)
Fiyatlar:  font-variant-numeric: tabular-nums — istisnasız
Satır uz.: 70 karakteri geçmez
```

Başlık için ikinci aile kullanılmaz; tek istisna editoryal Trendler başlıklarındaki Instrument
Serif Italic'tir (karar 0263). Kişilik ağırlık, boyut ve boşlukla
kurulur. Font bu fazda değişmez; depodaki değişken dosya 100–700 aralığını
zaten taşıdığı için 600 ek dosya gerektirmez.

### Tip rolleri

Büyük başlıklar `clamp()` ile akışkandır: telefonda küçük uçta, geniş
masaüstünde büyük uçta durur; arada kırılma noktası gerekmez.

| Rol | Belirteç | Boyut (min → max) | Ağırlık | Satır yük. | Harf aralığı |
| --- | --- | --- | --- | --- | --- |
| Display | `--text-display` | 40 → 64px | 600 | 1.1 | -0.02em |
| H1 | `--text-h1` | 32 → 40px | 600 | 1.15 | -0.015em |
| H2 | `--text-h2` | 24 → 32px | 500 | 1.25 | -0.01em |
| H3 | `--text-h3` | 20px | 500 | 1.25 | 0 |
| Gövde büyük | `--text-body-lg` | 18px | 400 | 1.6 | 0 |
| Gövde | `--text-body` | 16px | 400 | 1.6 | 0 |
| Küçük | `--text-small` | 14px | 400 | 1.5 | 0 |
| Meta | `--text-meta` | 13px | 400/500 | 1.5 | 0 |

Satır yüksekliği sütunundaki her değer bir belirteçtir: 1.1 `tight`, 1.15
`snug`, 1.25 `heading`, 1.5 `normal`, 1.6 `body`.

Ağırlık belirteçleri `--font-weight-regular/medium/semibold`, satır
yüksekliği `--line-height-tight/snug/heading/normal/body`, harf aralığı
`--letter-spacing-display/h1/h2`. Eski sabit ölçek (`--font-size-xl` …
`--font-size-xs` = 32/24/18/16/14/13) mevcut bileşenler için korunur; yeni
iş rol belirteçlerini kullanır. Negatif harf aralığı yalnızca 24px ve
üstünde uygulanır; gövde metninde harf aralığı değiştirilmez.

Display rolü sayfa başına en fazla bir kez, yalnızca editoryal giriş
başlığında (ana sayfa hero'su gibi) kullanılır. Bir sayfanın tek `<h1>`'i
görsel olarak Display veya H1 rolünde olabilir — görsel rol ile HTML başlık
seviyesi ayrı şeylerdir.

**Yasak: ALL CAPS.** Türkçede `text-transform: uppercase` i/İ ve ı/I nedeniyle
yanlış harf üretir. Etiketler cümle düzeninde yazılır.

## Fiyat farkı bileşeni

Ürünün imzası. Rozet değil, tipografik bir olay:

```
3.400 TL              üstü çizili, --ink-muted, 16px
1.290 TL              32px, weight 500, --ink
2.110 TL tasarruf     14px, --save
```

Sola hizalı, fotoğrafın hemen altında. Kutu yok, gölge yok, kenarlık yok.

## Kutu modeli: köşe, kenarlık, gölge, odak (karar 0026)

Karar 0026 ile public arayüz tek bir görsel dile geçer. Eski "köşe 0, gölge
hiçbir yerde yok" kuralı ve karar 0025'in bileşen bileşen büyüyen istisna
listesi bunun yerine aşağıdaki **belirteç tabanlı** modelle değişir. Fiyat
farkı bileşeni için "kutu yok, gölge yok, kenarlık yok" kuralı aynen geçerli.

**Geçiş kuralı:** Belirteçler Faz 1A'da tanımlandı; mevcut bileşenler
yeniden tasarlandıkları fazda bu modele taşınır. Paylaşılan temel
bileşenler (`Button`, `Input`, `Badge`, `Card`, `EmptyState`, `LoginModal`,
`ThemeToggle`, `ProductImage`, `UpdatedAt`) public arayüz yeniden tasarımında
taşındı (bkz. "Paylaşılan temel bileşenler"); bunları kullanan yönetim
ekranları da yeni görünümü bu bileşenler üzerinden alır. Henüz taşınmayan
sayfaya özgü bileşenler kendi fazlarında taşınır.

### Köşe yarıçapı

| Belirteç | Değer | Kullanım |
| --- | --- | --- |
| `--radius` | 0 | Eski köşesiz bileşenler; taşındıkça kullanımdan kalkar |
| `--radius-sm` | 6px | Küçük kontroller: rozet, etiket, küçük görsel |
| `--radius-md` | 12px | Buton, girdi, kart, ürün görseli |
| `--radius-lg` | 20px | Büyük editoryal yüzey, panel, modal, arama kutusu |
| `--radius-pill` | 999px | Chip, hap biçimli buton — koda `999px` yazılmaz |

İç içe yüzeylerde iç köşe dıştakinden küçük veya eşittir.

**Ölçek dışında kalan sabit değerler (PR 7).** Görünümü ya da bileşen ölçüsünü değiştireceği için
taşınmadı; yeni kodda örnek alınmaz: yazı 11, 12, 12,5, 15, 17 (kart fiyatı, karar 0399), 22, 26 ve
40 px; köşe 9, 16, 24, 28 ve 37 px. `rem` ile yazılmış 13, 14, 16 ve 18 px
karşılığı yazılar da kalır: eş belirteçleri px birimlidir ve tarayıcının varsayılan yazı boyutu
ayarını izlemez.

### Form kontrolleri (karar 0391)

`<input>`, `<select>` ve `<textarea>` görünümü `data-control` ile `semantic.css` kuralından alır;
sayfa modülü yalnız yerleşimi (genişlik, çok satırlı alanın yüksekliği) yazar.

| Özellik | Değer |
| --- | --- |
| Yükseklik | en az `--control-height` (44px); büyük düğme `--control-height-lg` (52px) |
| Köşe | alanlarda `--radius-md`; düğmeler için aşağıdaki kural |
| İç boşluk | `--space-2` / `--space-4`; çok satırlıda dikey `--space-3` |
| Yazı | `--text-body` (16px); etiket `--text-small` orta ağırlık; yardım ve hata `--text-meta` |
| Çerçeve | `--border-width` `--line-strong` |
| Etiket–alan aralığı | `--space-2` |

| Durum | Görünüm |
| --- | --- |
| Normal | `--surface-raised` zemin; yalnız okunur alan `--surface` |
| Hover | çerçeve `--ink-secondary` (hatalı alanda çerçeve `--alert` kalır) |
| Odak | `--focus-ring`, `--focus-ring-offset` |
| Devre dışı | %50 opaklık, `not-allowed` |
| Hata | `aria-invalid="true"`, çerçeve `--alert`, altta `aria-describedby` ile bağlı metin |
| Yükleniyor | düğme `disabled` + `aria-busy`, etiket eylemi söyler, tam opaklık, `progress` imleci |

Düğme biçimi korunur, biçimler birbirine çevrilmez:

- Oval işlem düğmeleri (iletişim, geri bildirim, anket, ortaklık önizlemesi, hesap şifresi, süzgeç
  "Uygula", sohbet geri bildirim penceresi) `shape="pill"` ile oval kalır.
- Giriş ve kayıt formlarının tam genişlikteki düğmeleri ve ürün fiyat alarmı düğmeleri `--radius-md`
  taşır.

Seçim kutusunun oku metin rengiyle çizilir; zorlanmış renklerde yerel kontrole döner. Onay kutusu ve
radyo 20px (`--space-5`), `accent-color: var(--accent)`; dokunma hedefi etiketiyle en az 44px'tir.

### Kenarlık

- `--border-width` = 1px. Kalın kenarlık yok.
- **Etkileşimli kontrol sınırı** (girdi, ikincil buton, chip): `--line-strong`
  (≥ 3:1, WCAG 1.4.11).
- **Dekoratif ayırıcı ve statik yüzey kenarı** (kart, liste satırı, bölüm
  çizgisi): `--line`.
- **Rozet:** dolgu yok, 1px kenarlık, `--ink-muted` metin.
- **Sohbette öneri rozeti (karar 0306):** yalnız öne çıkan ürün kartında, görselin sol üstünde
  `--brand` dolgulu, `--on-brand` metinli kapsül. Metin danışmanın doğrulanmış etiketidir; başka
  kartta dolgulu rozet kullanılmaz.

### Gölge

Gölge istisnadır, varsayılan değildir. Yüzen kart estetiği yok.

| Belirteç | Kullanım |
| --- | --- |
| `--shadow-xs` | Zemin üstünde duran etkileşimli yüzeyin dinlenme hali (ör. arama kutusu) |
| `--shadow-sm` | Aynı yüzeyin vurgulu hali (hover/focus-within), kaydırılmış yapışkan üst çubuk |
| `--shadow-md` | Yalnızca katman üstü öğeler: açılır menü, modal |

Kartlar gölge kullanmaz; ayrım `--surface-raised` / `--surface` zemin
kontrastı ve gerekirse `--line` ile sağlanır. Koyu temada gölge neredeyse
görünmez; orada ayrımı yüzey tonu taşır.

### Odak

Tek bir klavye odağı sistemi vardır ve her etkileşimli öğe onu kullanır:

```css
outline: var(--focus-ring);          /* 2px solid var(--focus-ring-color) */
outline-offset: var(--focus-ring-offset); /* 2px */
```

Yalnızca `:focus-visible` üzerinde uygulanır. `outline: none` ancak aynı
öğede (veya `:focus-within` ile kapsayıcısında) eşdeğer görünürlükte bir
odak göstergesi varsa yazılır. Odak rengi koda gömülmez — Faz 0'da
`SearchComposer`'daki gömülü `rgba(...)` halkası koyu temada görünmüyordu.

### Ürün fotoğrafı ve koyu tema

Beyaz zeminli ürün fotoğrafı koyu arka planda yüzen bir dikdörtgen gibi
durur. Kart zemini `--surface-raised` olur, fotoğraf o kartın içinde kalır.

`/trendler` kolajları bunun dışındadır (karar 0347; koleksiyon detayındaki ürünler ortak kartı kullanır, karar 0399):
fotoğraf `mix-blend-mode: multiply` ile `--media-mat` yüzeyine erir, kolaj karoları arasında
`--media-mat-gap` ince ayırıcı durur. Açık temada bu belirteçler eski değerlerin aynısıdır
(`--surface`, `--surface-raised`); koyu temada yumuşak nötr mat (sayfa zeminine 13.54:1, ayırıcı
11.29:1, mat/ayırıcı 1.20:1). Filtre, çerçeve, radyal gölge ve vinyet kullanılmaz; fotoğraf
küçültülmez ya da kırpılmaz. Özel editoryal kapak bu yüzeyi kullanmaz.

## Boşluk

4px tabanlı tek ölçek. Belirteç adındaki sayı 4px'in katıdır
(`--space-12` = 48px). Tek seferlik piksel değeri yazılmaz; ölçekte olmayan
bir değer gerekiyorsa önce ölçek tartışılır.

| Belirteç | Değer | Tipik kullanım |
| --- | --- | --- |
| `--space-1` | 4px | İkon–metin arası, sıkı iç boşluk |
| `--space-2` | 8px | Chip/buton içi dikey, küçük aralık |
| `--space-3` | 12px | Kontrol iç boşluğu |
| `--space-4` | 16px | Kart içi, mobil kenar boşluğu |
| `--space-5` | 20px | Kart içi (geniş) |
| `--space-6` | 24px | Kart arası, tablet kenar boşluğu |
| `--space-8` | 32px | Grup arası, masaüstü kenar boşluğu |
| `--space-10` | 40px | Başlık → içerik |
| `--space-12` | 48px | Mobil bölüm arası |
| `--space-16` | 64px | Tablet/laptop bölüm arası |
| `--space-24` | 96px | Masaüstü bölüm arası |
| `--space-32` | 128px | Büyük editoryal boşluk (yalnızca geniş ekran) |

Bölüm dikey boşluğu akışkandır:
`--section-space` = 48 → 96px, `--section-space-compact` = 32 → 64px
(`clamp()`, ekran genişliğiyle büyür). Bölümler bunu `Section` ilkeli
üzerinden alır; sayfa kendi dikey boşluğunu uydurmaz.

## Düzen ve kapsayıcılar

Sayfa gövdesi içerik türüne göre bir `max-width` ile sınırlanır. Beş değer
kasıtlıdır; yeni bir sayfa en yakın kategoriyi seçer, sayı uydurmaz.

| Bağlam | Belirteç | `max-width` | Örnek |
| --- | --- | --- | --- |
| Kompakt / form | `--content-width-compact` | 360px | `/giris` |
| Okuma akışı | `--content-width-reading` | 640px | hero + arama sütunu, yasal sayfalar |
| Karşılaştırma | `--content-width-comparison` | 720px | `/urun/<slug>`, `/yonetim/eslestirme` |
| Standart | `--content-width-standard` | 960px | tablo/yönetim, bölüm içeriği, sohbet sütunu (0278) |
| Geniş | `--content-width-wide` | 1280px | ana sayfa bölümleri, keşif ızgarası |

Genişlik `Container` ilkeliyle uygulanır (`packages/ui/src/Container.tsx`);
`max-width` sayfaya satır içi yazılmaz. Public sayfalarda geniş `Container`
kabuktan gelir; sayfa içindeki daha dar bölüm yalnızca ilgili
`--content-width-*` belirtecini `max-width` olarak kullanır. Mevcut sayfalardaki satır içi
`maxWidth: 360/720/960` değerleri ilgili sayfa yeniden tasarlanırken
`Container`'a taşınır.

**Kenar boşluğu (gutter)** — `--gutter`, içeriğin ekran kenarına değmesini
önler:

| Genişlik | `--gutter` |
| --- | --- |
| < 640px (telefon) | 16px |
| 640–1023px (tablet) | 24px |
| ≥ 1024px (laptop/masaüstü) | 32px |

## Duyarlı tasarım

Ayrı bir mobil görünüm yok, **tek akışkan düzen** var. Önce mobil yazılır,
geniş ekran `min-width` ile eklenir. Genişlik `flex`/`grid`, `max-width`,
`clamp()` ve `auto-fit`/`minmax()` ile akışkan tutulur; hiçbir bileşene sabit
piksel genişlik verilmez. Etkileşimli öğeler `min-height: 44px` taşır
(bkz. "Kalite tabanı").

**Referans kırılma noktaları.** Cihaz değil, içerik kırılır. Bir düzen
gerçekten değişmek zorundaysa (sütun sayısı, menü biçimi) yalnızca şu üç
değer kullanılır:

| Ad | `min-width` | Ne değişir |
| --- | --- | --- |
| `sm` | 640px | Tablet: gutter 24px, 2+ sütun ızgaralar |
| `lg` | 1024px | Laptop: gutter 32px, masaüstü gezinme, 3+ sütun |
| `xl` | 1440px | Geniş masaüstü: yalnızca ızgara yoğunluğu |

CSS özel özelliği `@media` koşulunda kullanılamadığından bu değerler
belirteç değil, belgelenmiş sabittir; `@media` yazan her dosya yalnızca bu
üç sayıyı kullanır. Cihaza özgü (`375px`, `414px`, `768px` vb.) sorgu
yazılmaz.

**Doğrulama genişlikleri.** Her yeni düzen şu genişliklerde kontrol edilir:
320, 360, 390 (telefon), 768 (tablet), 1024–1280 (laptop), 1440 ve 1920
(geniş masaüstü). 1920px ekran görüntüsü tek başına kabul ölçütü değildir.
320px'te yatay kaydırma olmaz; hiçbir metin taşmaz veya kırpılmaz. Flex
satırlarındaki metin girdileri `min-width: 0` taşır ki flex'in varsayılan
küçülmeme davranışı satırı taşırmasın (bkz.
`packages/ui/src/SearchForm.module.css`).

Keşif masonry ızgarası (`packages/ui/src/DiscoveryGrid.module.css`, 2/3/4/5 sütun) bu üç
noktayı zaten kullanır; artık istisna değil, kuralın örneğidir (dosyadaki
"istisna" yorumu bileşen yeniden tasarlanırken güncellenir).

## Katmanlar (z-index)

`z-index` yalnızca belirteçle yazılır:

| Belirteç | Değer | Kullanım |
| --- | --- | --- |
| `--z-base` | 0 | Normal akış |
| `--z-raised` | 1 | Kardeşinin üstüne çıkması gereken öğe (ör. kart içi rozet) |
| `--z-sticky` | 100 | Yapışkan üst çubuk |
| `--z-dropdown` | 200 | Açılır menü, mobil gezinme paneli |
| `--z-overlay` | 300 | Modal arka örtüsü |
| `--z-modal` | 400 | Modal, diyalog |
| `--z-toast` | 500 | Bildirim / kritik katman |

`LoginModal` örtüsü (`--scrim`) `--z-overlay`, diyaloğu `--z-modal` kullanır; yapışkan
üst çubuğun üstünde kalır.

Tek satırlık `<input>` placeholder'ları dar ekranlarda kırpılabilir — bu bir
düzen hatası değildir, tarayıcıların placeholder'ı sarmama (no-wrap)
davranışının doğal sonucudur. Placeholder metni yazarken bunu göz önünde
bulundur.

## Bileşen envanteri

| Bileşen | Nerede | Not |
| --- | --- | --- |
| Arama girdisi | ana sayfa, üst çubuk | Fotoğraf yükleme aynı girdide |
| Netleştirme çubuğu | `/ara` | Sonuçların üstünde, sonuçları beklemez |
| Sonuç sekmeleri | `/ara` | Üç sekme, tanımları `search.md` içinde |
| Ürün kartı | her yerde | Fotoğraf, marka (varsa), başlık, fiyat, mağaza ya da mağaza sayısı (karar 0399) |
| Fiyat farkı | ürün sayfası | Yukarıdaki blok |
| Beden rozeti | ürün kartı ve sayfası | "Senin bedenin var" |
| Mağaza satırı | ürün sayfası | Logo, fiyat, kargo dahil toplam, stok, çıkış |
| Fiyat konumu cümlesi | ürün sayfası | "Son 90 günün en düşüğü" — grafikten önce |
| Fiyat grafiği | ürün sayfası | Zaman orantılı SVG; 1-2 gözlemde nokta, 3+ gözlemde çizgi; dönem filtresi (karar 0168) |
| Sahte indirim notu | ürün sayfası | Nötr olgu sunumu |
| Alternatif şeridi | ürün sayfası | Yatay kaydırma, 4-6 ürün |
| Giriş modali | `/ara`, 2-3 sorgu sonrası | Sonuçlar arkada kalır |
| Keşfet ızgarası | `/kesfet` | Sıra-koruyan masonry (4/3/2 sütun), 22 px kart, yarı saydam alt bilgi katmanı (karar 0216) |
| Trend kartı | `/trend` | Kapak, başlık, ürün önizlemeleri |
| Sponsor rozeti | trend ve sonuçlar | Zorunlu, gizlenemez |
| Creator başlığı | `/@handle` | Avatar, isim, koleksiyon sayısı, takip |
| Eşleştirme kuyruğu | `/yonetim/eslestirme` | İki ürün yan yana, onayla/reddet |
| Sözlük editörü | `/yonetim/sozluk` | Tablo, satır içi düzenleme |
| Boş durum | her liste | Yönlendirme metni, illüstrasyon yok |
| Yükleniyor | görsel arama | İskelet kart, spinner değil |
| Affiliate bildirimi | çıkış öncesi ve altbilgi | Yasal zorunluluk |

## Paylaşılan temel bileşenler (packages/ui)

Aşağıdaki bileşenler kutu modeline taşınmıştır; sayfa bunları yeniden
stillemez, yalnızca yerleşim sınıfı verir. Tüm renkler, köşeler, boşluklar,
odak ve süreler belirteçtir; iki koyu tema yolu yalnızca belirteçlerle
çalışır.

**Button.** Varsayılan köşe `--radius-md`, `min-height: var(--size-touch-target)`,
odakta `--focus-ring`; renk geçişleri `--duration-fast` / `--ease-standard`,
yalnızca `prefers-reduced-motion: no-preference` içinde. Hover'da
`filter` kullanılmaz, zemin belirteci değişir.

| `variant` | Kullanım | Dinlenme | Hover |
| --- | --- | --- | --- |
| `primary` | Yeşil birincil eylem: yönetim paneli; public kodda kullanılmaz (karar 0376) | `--save` / `--on-save` | `--save` ile `--ink` karışımı (%12) — açıkta koyulaşır, koyuda açılır |
| `secondary` (varsayılan) | İkincil eylem | `--surface-raised`, `--line-strong` kenarlık | `--surface-hover` |
| `accent` | İşlevsel onay ve nötr birincil eylem (karar 0025, 0376) | `--accent` / `--accent-foreground` | `--accent-hover` |
| `brand` | Marka eylemi; yalnız "Eylem renkleri" tablosundaki yerler | `--brand-action-bg` / `--brand-action-ink` | `--brand-action-bg-hover` |
| `ghost` | Üçüncül eylem, ikon düğmesi, "Tümünü gör" | Zeminsiz, kenarlıksız | `--surface-hover` |

Ek, isteğe bağlı prop'lar: `size="lg"` (hero/form ana eylemi; 44px + 8px,
`--text-body-lg`), `shape="pill"` (`--radius-pill`, oval işlem düğmesi ve chip benzeri eylem),
`fullWidth` (mobil form eylemi). `ghost` tek başına kontrol sınırı
taşımadığı için yalnızca metni veya ikonu kendini açıkça belli eden yerde
kullanılır (ikon düğmesinde `aria-label` zorunlu).

**Input.** Etiket her zaman görünür (`--text-small`, orta ağırlık), girdi
`--surface-raised` zeminli, `--line-strong` kenarlık, `--radius-md`, 44px,
16px yazı (iOS odak yakınlaştırmasını önler). Hata `--alert` kenarlık + altta
`--alert` metin; isteğe bağlı `hint` yardım metni. İkisi de
`aria-describedby` ile girdiye bağlıdır, hata `aria-invalid` verir.

**Badge.** Dolgusuz, 1px `--line`, `--radius-sm`, `--text-meta`, orta
ağırlık. `tone="save"` yalnızca tasarruf olgusu (ör. "%20 daha uygun") için
metni `--save` yapar; yine dolgusuzdur. Sponsor rozeti bu bileşenle ve
gizlenemez biçimde gösterilir.

`tone="brand"`, Beta gibi sürüm etiketlerinde dolgusuzdur; yalnızca yazı ve
çerçeve yeşildir. `--brand-label` açık temada belirgin koyu yeşil, koyu
temada açık marka tonu sağlar. Üst menü ve giriş/kayıt ekranları aynı tonu kullanır.

**Card.** `--surface-raised`, 1px `--line`, `--radius-md`, gölge yok; iç
boşluk `--space-4`, ≥ 640px `--space-5`.

**EmptyState.** Ortalı, sakin; başlık `--text-h3` (compact'ta
`--text-body-lg`), açıklama `--ink-muted` ve en fazla 44 karakter
genişliğinde, eylem(ler) altta. `headingLevel={1|2|3}` verilirse başlık
gerçek başlık öğesi olur (sayfada başka `<h1>` yoksa `1`, bölümün tek
içeriğiyse `2`/`3`); verilmezse `<p>` kalır. Görsel boyut seviyeden
bağımsızdır.
`tone="compact"` liste/panel içinde, `icon` isteğe bağlı dekoratif ikon
(illüstrasyon değil).

**LoginModal.** Örtü `--scrim`: iki temada da koyu, yarı saydam; sonuçlar
arkada okunur kalır (karar 0002). Diyalog
`--surface-raised`, `--radius-lg`, `--shadow-md`; telefonda alta, ≥ 640px'te
ortaya yerleşir. Davranış:

- `aria-modal`, başlığa `aria-labelledby`, açıklamaya `aria-describedby`.
- Açılınca odak ilk içerik alanına (ör. e-posta girdisi) gider; yoksa ×
  düğmesine.
- Tab / Shift+Tab diyalog içinde döner; odak dışarı kaçarsa geri alınır.
- Esc ve görünür × düğmesi kapatır; örtüye tıklama kasıtlı olarak kapatmaz.
- Kapanınca odak modalı açan öğeye döner.
- Açıkken sayfa kaydırması kilitlenir (kaydırma çubuğu genişliği korunur,
  içerik yana kaymaz).

**ProductImage.** Server Component (istemci durumu yok, kart başına
hidrasyon adası oluşmaz). Varsayılan `loading="lazy"`, her zaman
`decoding="async"`. Düzen kayması olmaması için `aspectRatio` (veya
`width`/`height`) verilir. Görsel yüklenirken ve kırıkken aynı kutu
`--surface` zeminli kalır: alt metin görsel olarak saydamdır (ekran okuyucu
okur), kırık görselde `::before` kutuyu `--surface` ile kaplar (Chromium,
Firefox; Safari'de küçük kırık ikon nötr kutuda kalır). `fit="contain"` beyaz zeminli ürün fotoğrafını kırpmadan
gösterir; LCP görseli `loading="eager"` + `fetchPriority="high"` alır.
Varsayılan stiller sıfır özgüllüklüdür; tüketicinin sınıfı her zaman kazanır.

**İkonlar (`icons.tsx`).** Satır içi SVG, `currentColor`, `aria-hidden`;
isteğe bağlı `size` (px). Erişilebilir ad taşıyıcı düğmede durur.

**Taban stiller (`apps/web/app/globals.css`).** Gövde `--text-body` /
`--line-height-body`; `h1` `--text-h1` yarı kalın, `h2` `--text-h2`, `h3`
`--text-h3` orta ağırlık (sınıf her zaman üstüne yazar); `img` taşmaz;
form öğeleri fontu miras alır; `:focus-visible` güvenlik ağı olarak
`--focus-ring` çizer; `::selection` `--accent` ailesini kullanır.

## Ana ekranlar

**Ana sayfa.** Tek iş: arama başlatmak. Üstte girdi alanı, altında keşfet
ızgarası. Kayıt istenmez.

**Arama sonucu.** Netleştirme çubuğu (gerekiyorsa) → sekmeler → sonuçlar.
Netleştirme sonuçları asla bekletmez.

**Ürün sayfası (karar 0396).** Kullanıcı ilk ekranda karar verebilmeli.

- 1024 px ve üzerinde geniş galeri (küçük resimler solda dikey) ve 27,5rem karar sütunu:
  marka, başlık, fiyat, mağaza çıkışı, kaydet/alarm/paylaş, renk.
- Altında sırayla: mağaza karşılaştırması (yalnız iki ve üzeri ilanda), yurt dışı teklifi,
  fiyat geçmişi, daha uygun fiyatlı alternatifler.
- Fotoğraf kırpılmaz, oranı bozulmaz, büyütülmez. Koyu temada `--media-mat` üzerine `multiply`
  ile oturur; tam ekran görüntüleyici bunun dışındadır.
- Alternatif kartları paylaşılan `ProductCard`'dır; kart standardı değişirse sayfa onu izler.

**Creator vitrini.** Fotoğraf ızgarası hakim, metin minimum. Creator'ın kimliği
öne çıkar, platformun kimliği geri çekilir. Her kartta "daha uygununu bul"
eylemi görünür.

**Giriş modali.** Sonuçların üstünde, sonuçlar arkada okunur halde. Metin
kaydolmayı kazanç olarak sunar: "Hesabın yok mu? Ücretsiz kaydol, bu sonuçları
senin için saklayalım." SEO rotalarında asla gösterilmez.

## Metin kuralları

- Türkçe, cümle düzeninde, sade fiil.
- **"Satın al" yazılmaz.** Satışı biz yapmıyoruz. Doğrusu: "Trendyol'da aç".
- Buton, basınca ne olacağını söyler. Aynı eylem hep aynı isimle anılır.
- Boş ekran davettir: "Henüz kaydettiğin ürün yok. Beğendiğin bir ürünü kaydet,
  ucuzlayınca haber verelim."
- Hata ne olduğunu ve ne yapılacağını söyler, özür dilemez: "Bu mağazadan fiyat
  alamadık. Ürünü mağazada açabilirsin."
- Fiyatın yanında güncellenme zamanı yazılır: "2 saat önce güncellendi".
- Sahte indirim notu nötr olgudur: "Liste fiyatı 3 gün önce 2.400 TL'ydi."
- Seçilmiş içerik "kullanıcıların bulduğu" diye etiketlenmez.

## Hareket

Tek orkestre edilmiş an: görsel arama sonucunun gelişi, iskelet karttan gerçek
karta geçiş. Bölüm giriş animasyonu, kaydırma efekti, paralaks, kartı büyüten
hover yok. Etkileşimli öğelerin durum geçişleri (renk, kenarlık, gölge
tonu) kısa ve sakin olabilir.

| Belirteç | Değer | Kullanım |
| --- | --- | --- |
| `--duration-fast` | 120ms | Hover, basma, renk geçişi |
| `--duration-base` | 200ms | Açılır menü, odak halkası dışı durum değişimi |
| `--duration-slow` | 320ms | Modal/panel girişi, iskelet → kart |
| `--ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` | Varsayılan |
| `--ease-exit` | `cubic-bezier(0.4, 0, 1, 1)` | Kapanış |

`prefers-reduced-motion: reduce` altında süre belirteçleri `tokens.css`
içinde 0'a çekilir; belirteci kullanan her geçiş kendiliğinden kapanır.
Bileşenler buna ek olarak geçişi `prefers-reduced-motion: no-preference`
içinde tanımlamaya devam edebilir.

## Kalite tabanı

Mobilde çalışır, klavye odağı görünür, kontrast oranları her iki temada
yeterli (bkz. "Renk belirteçleri"), fotoğraflar `alt` metinli, dokunma
hedefleri 44px. Ekranda görünmeyen ama ekran okuyucuya söylenmesi gereken
metin `VisuallyHidden` ile yazılır.

Dokunma hedefi belirteci `--size-touch-target` (44px); `44px` koda yeni
yazılmaz, mevcut kullanımlar bileşen taşındıkça belirtece geçer.

**Dokunma alanı (PR 10b):** telefonda tek başına duran her bağlantı ve düğme 44px'tir (alt bilgi,
başlıktaki "Giriş yap", giriş sayfası bağlantıları, "Tüm kategoriler", çerez kategorisi etiketi).
Metin içindeki bağlantılar bu kuralın dışındadır.

**Ana sayfa arama kutusu odağı:** fare ve dokunmada yalnız kenarlık koyulaşır; kutuya Tab ile
gelindiğinde ayrıca `--focus-ring` çizilir (`useKeyboardFocusRing`).

**Public site kabuğu (Faz 1B, `apps/web/app/public-site-shell.tsx`):** her
public sayfa `SkipLink` ("İçeriğe geç", ilk odaklanabilir öğe) → üst çubuk →
`<main id="icerik">` → altbilgi yapısını bu kabuktan alır. `<main>` ve
`Container size="wide"` (yatay `--gutter`) kabuğa aittir; sayfa ikinci bir
`<main>` veya kendi yatay kenar boşluğunu üretmez, daha dar içerik yalnızca
`max-width: var(--content-width-*)` kullanır (`Container` iç içe konmaz,
gutter iki kez uygulanırdı). Kabuk dışındaki sayfalar (giriş gerektiren
hesap sayfaları, `/yonetim`, `[...link]` bekleme ekranı) kendi `<main>`'ini
taşır; bunlar Faz 1B kapsamı dışında, atla bağlantısı henüz yok.

**Giriş sayfaları (`/giris/*`, PR 10a):** `SkipLink` `giris/layout.tsx`'ten, `<main id="icerik">`
her sayfanın panelinden gelir.

**Form sonucu:** sunucu eylemi hata döndürünce odak ilk hatalı alana, alan hatası yoksa uyarıya
taşınır (`useFormResultFocus`); hata metni alana `aria-describedby` ile bağlıdır.

**Başlık sırası:** seviye atlanmaz; görünür bir ara başlık yoksa `VisuallyHidden as="h2"` yazılır.

## Düzen ilkeleri (packages/ui)

Faz 1A'da eklenen düzen ilkeleri; sayfa ve bileşenler satır içi `style`
yerine bunları kullanır. Görsel tasarım dayatmazlar — yalnızca genişlik,
boşluk ve akış.

| İlke | İşi |
| --- | --- |
| `Container` | `max-width` (beş boyut) + yatay `--gutter` + ortalama |
| `Stack` | Dikey akış, belirteçli `gap` |
| `Cluster` | Yatay, sarılabilen akış, belirteçli `gap` |
| `Section` | Bölüm dikey boşluğu, semantik öğe seçimi |
| `VisuallyHidden` | Görsel olarak gizli, erişilebilir metin |
| `SkipLink` | Odaklanınca görünen "İçeriğe geç" bağlantısı |

## Sohbet başlığı eylemleri ve Kütüphane paneli

- Sohbet başlığının sağı her genişlikte aynı sırada: **paylaş, ara, Kütüphane ⌄, profil**.
  Paylaş ve ara dairesel, `--line-strong` çerçeveli 44 px düğmedir (`HeaderCircleButton`);
  profil fotoğrafı çerçevesizdir. Kütüphane ikonsuz metindir, yanında aşağı/yukarı ok.
- Dar ekran: 390 px altında marka italik taşması için boşluk, 380 px altında ara düğmesi
  gizlenir (marka bağlantısı ana sayfaya götürür), 360 px altında düğmeler 40 px olur.
- Kütüphane paneli: `--radius-lg` kart. Telefonda başlığın altında, kenarlardan 12 px
  içeride açılan kart (alttan sayfa değil); masaüstünde sağa hizalı açılır pencere.
  Üstte kategori çipleri, satırda küçük resim + başlık + `marka · fiyat` + ok, altta arama
  alanı ve `‹ n+ ›` sayfalama. Toplam bilinmediği için gösterge `n` ya da sonraki sayfa
  varsa `n+`'dır. Görünür panel başlığı yoktur (ekran okuyucu için gizli `h2`).

## Marka ile ilişki

Marka mavisi logo, pazarlama ve e-posta başlığında kullanılır; **ürün arayüzüne
girmez.** Arayüzdeki tek dekoratif olmayan vurgu tasarruf tutarıdır
(`--save`); `--accent` nötr birincil eylem rengidir (karar 0025), `--warning`
ve `--alert` yalnızca durum bildirir. Mobil uygulamada `--verified` mavisi "Yeni sohbet",
açık anahtar ve kullanım çubuğunda da kullanılır (karar 0350). Detay: `docs/brand.md`.

Font adayları ve onay testi de `docs/brand.md` içinde.

**Yönetim istisnası (karar 0084):** `--brand` (marka limonu, uygulama
ikonundan ölçüldü) yalnızca `/yonetim`'de etkin gezinme, seçim ve odak
göstergesinde kullanılır; açık temada metin ya da tek başına çizgi olarak
kullanılmaz (beyaz üzerinde ~1.3:1).

**Public dekoratif istisna:** public sayfalarda marka limonu metin, ikon,
tek başına çizgi ya da durum rengi değildir. Dekor katmanları `aria-hidden`,
tıklanmaz, `forced-colors` ve baskıda gizlidir; altlarındaki metin kontrastı
≥ 4.5:1 kalır.

**Yapay zekâ ve seçili durum (karar 0376):** yukarıdaki yasağın istisnası. Limon, yapay zekâ
eyleminde ve göstergesinde zemin olarak (`--ai-bg` / `--ai-ink`) kullanılır; seçili durum kendi
`--selected-*` belirteçlerini kullanır (karar 0384). Açık temada limon metin yoktur.

**Markalı footer:** `SiteFooter`, header ile aynı gerçek uygulama ikonunu ve
ManiCepte marka adını taşır. Nötr yüzey, kısa limon vurgu çizgisi, bağlantı
kolonları ve kompakt yasal alt banttan oluşur. En altta ManiCepte'ye ait büyük
yeşil kelime işareti yumuşak dikey geçişi ve footer zeminiyle birleşen
parlamasıyla tabana arka plan katmanı olarak oturur; harflerin altı kesilmez.
Büyük marka alanı telif satırının hemen altında yer alır; footer içeriğine
binmez ve ayrı renkli bir bölüm veya şerit oluşturmaz. Bu alan
Dupe footer'ındaki ölçek ve yerleşim fikrini ManiCepte renkleriyle yorumlar,
bağlantı düzenini veya görsel kimliğini kopyalamaz. Affiliate cümlesi footer'da yoktur (ürün sayfasında, tıklama
noktasında); fiyat/stok uyarısı footer'da kalır.

**Erken erişim rehberi:** Landing hero'sundaki maskot elini kaldırmış sabit
selam pozundadır; kol veya gövde animasyonu yoktur. Örnek deneyim, sayfa
kaydırıldıkça dört aşamayı aynı yapışkan sahnede gösterir: kullanıcının
ihtiyacını yazması, ManiCepte'nin anlaması, seçenekleri araştırması ve en iyi
fiyat-kalite dengesini öne çıkarması. Tarif, fotoğraf ve bağlantı giriş yolları
aynı temsili composer içinde görünür. Büyük rehber robot sahnenin sağında kalır
ve her aşamada anlamlı, sabit bir poza geçer; zıplama veya yürüme animasyonu
yoktur. Yukarı kaydırma aşamaları tersine çevirir. Azaltılmış hareket
tercihinde doğrudan tamamlanmış durum gösterilir. Sonuç
alanı markasız, nötr ürün görselleri kullanır; fiyat, mağaza veya indirim
uydurulmaz. Sayfanın sonunda footer'dan hemen önce, robot ve doğrulanmış resmi
sosyal hesaplar aynı ManiCepte günlüğü sahnesinde yer alır; bu sayfada footer
sosyal grubu tekrar çizilmez. Landing footer'ı, diğer public sayfaları
etkilemeyen sade bağlantı varyantını kullanır.

**Yüzen hızlı arama (karar 0093):** ana sayfada ana kutu ekrandan çıkınca
aşağı kaydırmada beliren, yukarı ≥ 24px kaydırmada gizlenen kompakt kutu
(`SearchComposer variant="mini"`). Masaüstünde altta ortalı (≤ 640px),
telefonda alta yapışık (güvenli alan dahil). Kapatma yalnızca sayfa ömrü
boyunca; depolama yok.

## Karara bağlanacaklar

1. Ürün kartında mağaza logosu gösterilecek mi? Logo hakları ve görsel gürültü.
2. Marka mavisinin kesin hex değeri (yeni logo çizildiğinde).

## Mobil sohbet (karar 0300)

640 px altında sohbet: ~56 px üst çubuk, ~54 px kapsul composer, netleştirme paneli composer'ın üstünde,
sıralama sekmeleri tek satır (~34 px görsel, 44 px dokunma alanı), kart köşesi 16 px, kart boşluğu 12 px,
asistan ve kullanıcı metni 16 px. Tüm değerler mevcut belirteçlerden; renk eklenmedi.

## Ortak ürün kartı (karar 0399)

Bütün ürün gösterim yüzeylerinin standardı (`ProductCard` varsayılanı; geçiş aşamalı,
karar 0399 "Kapsam genişlemesi"): kutusuz kart, `--radius-lg`
görsel; marka, en çok iki satır ad, 17 px / 700 fiyat, mağaza. Favori görselin sağ üstünde ve
nötr, "⋯" marka satırında (marka yoksa satır açılmaz, adın sağında). İndirim yalnız `--save`; yeni lime kullanılmaz. Veride olmayan bilgi
(marka, mağaza, renk) için yer açılmaz ya da uydurulmaz. Sütun sayıları ve masonry değişmez.
Görselsiz üründe yer tutucu `--surface`. Alarmlarım liste düzenindedir: kutusuz satır, güncel
fiyat, alarm koşulu ve durumu, "Kaldır".

## Fiyat düşüşü kartı (karar 0379, 0399)

Ortak kart üzerine alt alta üstü çizili referans fiyat ve "↓ %N", tasarruf tutarı ve küçük fiyat çizgisi;
hepsi `--save`. Satırda masaüstünde ~5,5, tablette ~3,5, telefonda ~2,2 kart.
