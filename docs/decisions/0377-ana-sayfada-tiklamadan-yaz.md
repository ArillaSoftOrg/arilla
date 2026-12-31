# 0377 - Ana sayfada tıklamadan yaz

**Karar.** Masaüstünde ana sayfa açıkken hiçbir alan odakta değilse, yazılan ilk karakter (ya da
yapıştırılan metin) arama kutusuna gider. Yalnız `HomeSearchComposer` içindeki
`useHomeTypeToSearch` (`apps/web/app/home-type-to-search-client.ts`) dinler; karar mantığı saf
`home-type-to-search.ts` içindedir ve birim testlidir. Dinleyici ana sayfa kutusuyla birlikte
bağlanır ve ayrılır; `/kesfet`, `/trendler`, ürün, hesap ve yönetim sayfalarında yoktur.

**Mekanizma.** `keydown`'da kutu `focus({ preventScroll: true })` ile odaklanır; tuş basışı
İPTAL EDİLMEZ. Tarayıcı karakteri yeni odaktaki kutuya kendisi yazar: ilk karakter kaybolmaz,
ikilenmez; Türkçe karakter, büyük harf, ölü tuş ve IME birleştirmesi yerel yoldan geçer.
Yapıştırma `paste` olayında yakalanır, `execCommand("insertText")` ile eklenir (geri alma yığını ve
`input` olayı korunur; kutu satır sonlarını eskisi gibi düzler). Kutu zaten odaktaysa hiçbir şey değişmez.

**Boş alana tıklama.** Kamu kabuğunun `<main tabIndex={-1}>` öğesi (SkipLink hedefi) içindeki boş
alana tıklanınca odağı alır; bu yüzden `main` odağı `body` gibi boş sayılır (SkipLink'ten sonra yazmak
da kutuya gider). Kutu yeniden odaklanırken imleç taslağın sonuna alınır; kutuda kalan seçim
korunmaz, yoksa ilk tuş taslağı silerdi.

**Yakalanmayan durumlar.** Dokunmatik/kaba imleç (`(hover: hover) and (pointer: fine)` değilse;
mobilde klavye kendiliğinden açılmaz); odakta başka bir öğe (alan, düğme, bağlantı); açık `dialog`
ya da `aria-modal`; kutu pasif/salt okunur ya da görünüm dışı (kaydırma konumu değişmez); Ctrl/Cmd
kısayolları; Windows/Linux'ta tek başına Alt; Boşluk (sayfa kaydırma); Enter, Escape, Tab, ok ve
işlev tuşları; devam eden IME birleştirmesi. İstisnalar: AltGr (Ctrl+Alt) ve macOS'ta Option,
karakter katmanı olduğu için (Türkçe Q'da `@`, `€`, `~`) kabul edilir.

**Gerekçe.** ChatGPT, Gemini ve Claude'daki alışkanlık; ana sayfanın tek işi arama. `autoFocus`
mobilde klavyeyi açar ve ilk odağı SkipLink'ten alır; bu yöntem odağı yalnız kullanıcı yazınca taşır.
Ekran okuyucuların tarama kipi tuşları sayfaya iletmez, bu yüzden etkilenmez.

**Reddedilen.** (1) `autoFocus`: mobilde klavye, ilk odak SkipLink'ten gider. (2) `keydown`'ı
iptal edip karakteri elle eklemek: IME, ölü tuş ve geri alma bozulur. (3) Uygulama genelinde klavye
yakalayıcı: diğer sayfalarda ve kısayollarda yan etki; kural dışı. (4) Kutuyu görünüm dışında
odaklamak: kullanıcı görmediği yere yazar ve sayfa kayar.

**Eksik doğrulama (açık iş).** (1) Firefox'ta davranış HİÇ denenmedi: geliştirme makinesinde
(macOS 27 + Playwright Firefox 162) tarayıcı açılmadı. (2) Gerçek IME (Japonca/Çince/Korece) ve gerçek
mobil cihaz klavyesi denenmedi; `Process`/ölü tuş yalnız odak taşır, birleştirme yeni odaktaki kutuda
sürer varsayımı sentetik olayla sınandı. (3) Chromium dışındaki motorlarda Türkçe karakterli gerçek tuş
olayı üretilemedi (Playwright ABD düzeni); mantık motordan bağımsız ve birim testli. Doğrulandı:
Chromium ve WebKit masaüstü, Pixel 7 ve iPhone 13 dokunmatik emülasyonu.
