# 0386 — Web ve mobil için tek sohbet turu: tek iş, tek kurucu

## Karar

- Ortak bir özellik önce sunucuda (`packages/core`) uygulanır. İş mantığı web ve mobilde ayrı ayrı
  yazılmaz; istemciler yalnız platforma özgü sunumu yönetir.
- Sohbet turunun yan etkili işi (arama kaynağı, ücretli çağrı, kayıt, puan) ile cevabın okunup
  dizilmesi ayrılır: iş `packages/core/src/chat/turn` içinde bir kez yapılır; okuma yan etkisizdir.
  Sayfa çizimi ve istemci kodu ücretli çağrı başlatmaz, kayıt yazmaz. Ortak işlevler:
  `composeSearchTurn` (arama turunun bütün kararları), `planAssistantMessage` (mesajda ne gösterilir),
  `ensureAutoShopping`, `recoverPendingTurns`. Görünür bayraklar `core/config/features.ts`'tedir.
  `composeSearchTurn` tam yan etkisiz DEĞİLDİR: ilk okuyan istek aramayı, Shopping'i ve
  değerlendirmeyi mevcut kilit ve kayıtlarla bir kez üretir, sonrakiler okur.
- Bir platformda bilinçli olarak desteklenmeyen özellik `docs/mobile-parity.md`'ye gerekçesiyle
  yazılır. Yazılmamış fark hatadır.
- İstemci `X-ManiCepte-Client: <platform>; <sürüm>; blocks=…` gönderir. Bu bilgi **hiçbir zaman
  yetki kaynağı değildir**: erişim, bayrak, kota ve veri kararı ona bakmaz; yalnız aynı kullanıcının
  göreceği içeriğin sunumu uyarlanır.
- `/api/mobile/v1` yalnız eklemeyle değişir. Başlıksız istemci ilk yayınlanan uygulama sayılır
  (`BASE_BLOCKS`); çizemediği blok metne çevrilir ya da atlanır.
- Yeni blok türü web'de ve mobilde gösterilmeden ve parite testi eklenmeden bitmiş sayılmaz.

## Gerekçe

Web, turun bir kısmını (internet araması, otomatik Shopping, danışman, link lig kaydı) sayfa
çizerken yapıyordu ve cevabı `feed.ts`'ten ayrı diziyordu. Sonuç: web'e eklenen özellik mobilde
yoktu (otomatik Shopping, kesilmiş arama mesajı, boş sonuçta rehber) ve 1.0.0 uygulaması araştırma
kaynaklarını kaybetmişti (`sources` bloğunu tanımıyor).

## Reddedilen alternatifler

- Farkları tek tek `feed.ts`'e taşımak: aynı ayrışma bir sonraki özellikte yeniden oluşur.
- Web'i JSON API istemcisine çevirmek: sunucu bileşenleri core'u doğrudan çağırabiliyor.
- Yeni işçi servisi: mevcut cron kapsayıcısı ve tur kirası yeterli.
- İstemci sürümüne göre özellik açmak: başlık istemcinin beyanıdır, yetki olamaz.
