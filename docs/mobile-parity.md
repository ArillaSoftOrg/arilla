# Web ve mobil farkları (karar 0390)

Burada yazmayan bir davranış farkı hatadır. Android ve iOS aynı koddur (`apps/mobile`); iOS cihazda
doğrulanmadı.

## Bilinçli istisnalar

| Özellik | Durum | Gerekçe |
|---|---|---|
| Google internet araması (grounding) sonuçları | Mobilde kapalı | Search Suggestions gösterim şartları için uygunluk doğrulanmadı; `docs/research/mobil-google-grounding.md` |
| Piyasa (Cimri) fiyat geçmişi | Mobil yalnız kendi mağaza gözlemlerimizi alır | Karar 0416 |
| Yaş notundaki "ManiPuan 18 yaş ve üzeri içindir" cümlesi | Mobil tanıtım ve girişte yok, web'de var | ManiPuan sonraki sürüme ertelendi (2 Ocak 2027); web'deki not ve hukuk metinleri değişmedi |
| Lig, ManiPuan, görev ve ödül (Hesabım kartı) | Mobilde gizli, web'de sunucu bayrağına bağlı | İlk mağaza sürümünde yok (2 Ocak 2027); `LEAGUE_VISIBLE` |

## İşlevsel farklar (1 Ocak 2027)

Kanıt kod incelemesidir (web sayfaları ve `/api/mobile/v1` uçları); her satır ekranda denenmedi.
Öncelik P1 > P2 > P3 sırasıdır; her aşama ayrı onayla başlar. "API" sütunu, farkı kapatmak için mobil API'de ek alan ya da uç gerekip gerekmediğini söyler.

### P1: İlk kararlı sürüm için; yanlış ya da eksik bilgi gösterebilen farklar

| Alan | Web | Mobil | API |
|---|---|---|---|
| Ürün sayfası: teklifler, fiyat farkı, kargo, stok, kur | Hibrit düzen (karar 0396) | Aynı kurallar ve cümleler, kart düzeni (karar 0407) | Hazır |
| Ürün sayfası: fiyat geçmişi grafiği | Var | Veri API'de (karar 0416); ekran çizimi yok (4b) | Hazır |
| Ürün sayfası: başlık altındaki geçmiş özeti | Var | Yok | Gerekir |
| Ürün sayfası: beden/boyut seçimi | Yalnız aynı boyut kıyaslanır (karar 0033) | Aynı (karar 0407) | Hazır |

### P2: İlk kararlı sürüm için; sohbet ve keşif eşitliği (yol haritası 2 ve 3)

| Alan | Web | Mobil | API |
|---|---|---|---|
| Kartta kaydetme | Sohbet, arama, Keşfet, ana sayfa, Geçmişim, Hesabım, alternatif, Trendler, Fiyatı Düşenler, Fırsatlar ve paylaşılan sohbet kartlarında kalp (karar 0418) | Ürün kartlarında (sohbet, misafir sohbet, Keşfet, trend, benzer ürünler, Araştırmalarım) ve ürün sayfasında kalp; durum `GET library/ids` ile ortak; okunamayan durum "kayıtlı değil" gösterilmez (karar 0418). Cihazda doğrulanmadı. Kompakt küçük görsellerde kalp yok. Web'de kalbi olan Geçmişim, Fiyatı Düşenler ve Fırsatlar ekranları uygulamada yok | Karşılandı |
| Kartta marka | Veride varsa | Misafir araması, trend ayrıntısı ve benzer ürünlerde var; Keşfet ve Kütüphane yanıtlarında gelmiyor | Gerekir |
| Sonuç sekmeleri (sıralama) | `ResultTabs` | Yok | Gerekir |
| Alternatif şeridi (sonuçlarda) | `AlternativesStrip` | Yalnız ürün sayfasında "Benzer ürünler" | Gerekir |
| Öne çıkan ürün kartları, öneri rozeti | `FeaturedPicks` | Danışman metni düz yazı | Gerekir |
| Ürün karşılaştırma | Seçim çubuğu ve "⋯" menüsü | Yalnız sunucunun gönderdiği tablo; seçim yok | Gerekir |
| Sonuç ve açıklama oyu | Var | Yok | Gerekir |
| Yanıtı kopyalama, sohbet paylaşma | Var | Yok | Paylaşma için gerekir |
| Ürün sayfası: paylaş, sorun bildir | Var | Yok (genel "Sorun bildir" ayarlarda) | Paylaşma için gerekmez |
| Keşfet bölümlerinin tek derleyicisi | `/kesfet` masonry, `catalog.discover` | İki sütun sabit ızgara | Gerekir |

### Kapatılan farklar

| Alan | Web | Mobil | Not |
|---|---|---|---|
| Soru kartı: serbest cevap | Kart içi alan (karar 0412) | Kart içi alan (karar 0412) | Metin isteğinde isteğe bağlı `questionId`, `MobileQuestion.mode` eklemeli. iOS cihazda doğrulanmadı. |

### P3: İlk kararlı sürümü engellemez (yol haritası 4 ve sonrası)

| Alan | Web | Mobil | API |
|---|---|---|---|
| Fiyat alarmı | Kur, listele, sil | Listele, sil | Gerekir |
| Fiyatı Düşenler | `/fiyati-dusenler` | Yok | Gerekir |
| Ürün sayfası: beden, renk, stok alarmı | Var | Yok | Gerekir |
| Fırsatlar, Teklifler | Var | Yok | Gerekir |
| Gezinme geçmişi sayfası | `/gecmis` | Kütüphane "Araştırmalarım"; ayrı sayfa yok | Gerekir |
| Telefonla giriş, şifre ve oturum yönetimi | Var | Giriş web sayfasıyla; yönetim yok | — |
| Push bildirimi | Yok | Yok | — |

Mobilde masonry yoktur; web masonry'si değişmedi.

## Henüz tek yerde kurulmayan sunumlar

Arama turu (`composeSearchTurn`) ve mesajda neyin gösterileceği (`planAssistantMessage`) ortaktır.
Link sonucu, canlı/ikinci el kartları, araştırma cevabı ve misafir araması aynı çekirdek verisini
okur ama web ve mobilde ayrı dizilir. Bilinen küçük farklar:

- Karşılaştırma takip çipi mobilde yok (ürün seçme paneli web'e özgü).
- Sorulmayan sorunun seçenekleri web'de çip, mobilde tek satır metin.
- Mobilde ürün fotoğrafları her ekranda mat yüzeyle çizilir (`--media-mat` + `multiply`, `ui/media.tsx`); web bunu
  yalnız Trendler'de uygular (karar 0347).
- Ürün kartı web ile aynı düzendir (karar 0399, 0400). Web trend ve ürün sayfası alternatiflerinde
  eski kartı kullanır; mobil her yüzeyde yeni kartı çizer.
- Yurt dışı teklifte mobil kart kur notunu gösterir (web kartı göstermez, web ürün sayfasında kur
  bilgisi vardır). Mobil ürün sayfası web ile aynı kur notunu gösterir (karar 0407).
- Renk rolleri web ile aynıdır (karar 0394). Mobile özgü lime eylem: karşılama ekranındaki "Başla".
- Mobil API stok durumunu `offerView`'da üç durumlu verir (karar 0405). 0407'den önceki uygulama
  sürümü bunu okumaz: bilinmeyen stok orada stokta sayılır, TL teklifleri tükenmişse yurt dışı teklif lime
  olabilir.

## Geri alma

| Bayrak | Etkisi |
|---|---|
| `TURN_WORK=legacy` | Mobilde otomatik Shopping, araştırmayı sunucuda başlatma, link lig kaydı ve cron kurtarma kapanır |
| `MOBILE_COMPOSER=legacy` | Mobilde web ile eşitlenen metin ve sıra kuralları eski haline döner |
| `FEATURE_PLATFORM_OFF=image:ios` | Bir özelliğin arayüzünü tek platformda kapatır (sunucu uçları açık kalır) |

Web'in ortak kurucuya geçişinin bayrağı yoktur; geri alma commit'i geri almaktır.
