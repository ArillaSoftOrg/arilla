# 0373 - Route Handler 404'leri görünür belge döner

**Karar.** `app/[slug]/route.ts` (kök tek parçalı yollar), `app/git/[offerId]/route.ts` ve
`proxy.ts`'in yönetim ana makinesi `not_found` kararı gövdesiz 404 yerine
`@arilla/core/not-found-document` belgesini (gerçek 404 durum kodu, noindex, önbelleksiz) döndürür.
Yönetim alanı kendi kabuğunda 404 gösterir (`yonetim/not-found.tsx`, `yonetim/[...rest]`).
Yapı testi (`app/not-found-structure.test.ts`) `/api/*` dışındaki handler'lara `notFound()` girmesini engeller.

**Gerekçe (#717).** Next 16'da Route Handler içindeki `notFound()` yalnızca durum kodunu verir,
`not-found.tsx`'i çizmez; handler'da `NextResponse.rewrite` de desteklenmez
(`app-route/module.js` hata fırlatır). `/olmayan-sayfa` 404 + 0 bayt dönüyordu.

**Reddedilen.** (1) Handler'ı sayfaya çevirmek: 302/`no-store`/sayım davranışı değişirdi.
(2) Handler'dan kendi sunucusuna `fetch` ile gerçek 404 sayfasını almak: tarayıcı/tarayıcı-botu
her yanlış adreste ikinci bir tam sayfa çizimi yaptırır, iç adres ve çerez aktarımı kırılgan.
(3) Proxy'de tüm tek parçalı yolları çözmek: her isteğe veritabanı sorgusu.

**Bilinen fark.** Bağımsız belge, uygulamanın çizdiği 404'ün (üst menü, alt bilgi, IBM Plex) birebir
aynısı değildir: marka işareti, kart, metin ve düğmeler aynı; kabuk ve yazı tipi yoktur
(bakım belgesindeki ilke, karar `maintenance`).
