# 0319: Trendler sezon ve yayın takvimi politikası

Durum: **kabul edildi; çekirdek sözleşme + public okuma katmanı uygulandı, bayrak KAPALI**
(`TRENDS_SCHEDULE_POLICY`, varsayılan kapalı; yalnız `on` açar). Yönetim paneli arayüzü ayrı iştir.
Dayanak: 0077 (pencere editoryal tahmindi), 0158 (sitemap/yapısal veri), 0317 (kategori/tema).
0077 ve 0158'in "pencere erişim sınırı değildir / listelemeyi etkilemez" kısmını bayrak açıkken daraltır.

## Karar

Statü (draft/published/archived) editoryal yaşam döngüsüdür; takvim, yayındaki koleksiyonun otomatik
görünürlüğüdür. Tek saf fonksiyon `trendPhase(trend, now)` (`packages/core/src/trends/schedule.ts`):

| Faz | Koşul |
|---|---|
| `permanent` | evergreen (pencere yok sayılır) |
| `unscheduled` | sezonluk/kampanya, iki uç da boş |
| `upcoming` | `now < active_from` |
| `ended` | `now >= active_until` |
| `live` | diğer (boş uç sınırsız) |

Başlangıç dahil, bitiş hariç (mevcut `isTrendActiveNow` ile aynı; testle sabit).

| Yüzey (bayrak açık) | permanent / live / unscheduled | upcoming | ended sezonluk | ended kampanya |
|---|---|---|---|---|
| Ana sayfa, Öne Çıkanlar, kategori, tema, Tüm koleksiyonlar | görünür | yok | yok | yok |
| `/trendler/<slug>` | 200 | 200 + noindex | 200, mevcut SEO (indekslenir) | 200 + noindex |
| Sitemap | var | yok | var | yok |

- Public "Sezon dışı" alt grubu YOKTUR.
- `featured` bayrağı silinmez; listelenmeyen fazlarda etkisizdir (`isTrendEffectivelyFeatured`).
- Takvimsiz sezonluk görünür (yönetimde uyarı: sonraki iş). Yeni kampanyada iki tarih zorunlu: yönetim işi.
- Biten sezonluk doğrudan URL'de sezon notu gösterilir: arayüz notu sonraki iş (`trendNeedsSeasonNote` hazır).
- Saat dilimi: yeni girilen tarihler Europe/Istanbul gün sınırlarıyla üretilir (`istanbulWindowFromDays`:
  ilk gün 00:00 TSİ dahil, son günün ertesi 00:00 TSİ hariç). Saklanan mevcut tarihler (UTC gece yarısı
  tohumları dahil) DEĞİŞTİRİLMEZ; anlık olarak olduğu gibi yorumlanır.
- Migration, zamanlanmış iş ve önbellek yoktur: faz her istekte `now` ile hesaplanır.

## Yönetim paneli (uygulandı)

- Liste: yayın durumu ile takvim fazı ayrı sütunlar; "Public görünürlük" sütunu BUGÜNÜN gerçek durumunu
  gösterir (bayrak kapalıyken takvim hesaba katılmaz), politika açılınca olacak durum ayrı bir ipucudur
  ("Politika açılınca listeden çıkar"). Takvim filtresi (`takvim=kalici|sezonda|yaklasan|bitti|takvimsiz|uyari`).
- Uyarılar (`trendScheduleWarnings`): yayında ama bitti/başlamadı, öne çıkan ama sezon dışı, takvimsiz sezonluk,
  eksik tarihli kampanya, süresi dolmuş taslak, kalıcıda gereksiz tarih.
- Editör: Europe/Istanbul gün girişi (`type=date`), "son gün dahil", canlı özet, "Tarihleri +1 yıl taşı".
  Dokunulmamış alan kayıtlı anı aynen korur (eski UTC tohumları açılışta/ilgisiz kayıtta DEĞİŞMEZ).
- Doğrulama istemci ve sunucuda AYNI işlevle (`validateTrendSchedule`): değişen uç Istanbul gün başlangıcında
  olmalı; yeni ya da türü/tarihi değişen kampanyada iki tarih zorunlu. Değişmeyen eski tarihler muaftır.
- Doğrudan URL: biten sezonluk/kampanyada ve yaklaşan koleksiyonda (başlangıç tarihi ile) sade bilgilendirme (yalnız bayrak açıkken).

## Etkinleştirme

Bayrak kapalıyken davranış aynen eskidir (`indexable` her zaman `true`). Açmadan önce mevcut koleksiyon
tarihleri editoryal olarak gözden geçirilmelidir: bugünkü veride listelenen sezonluk koleksiyonların çoğu
`ended`/`upcoming` olduğundan açılış moda sekmesini ve ana sayfa rayını belirgin biçimde değiştirir.

## Reddedilen alternatifler

- Pencere dışını 404 yapmak: biten sezonluk organik trafiği ve dış bağlantıları kaybeder.
- Public "Sezon dışı" alt grubu: ürün kararıyla reddedildi.
- Zamanlanmış iş ile statü değiştirmek: ek altyapı, geri alınması zor; hesaplama yeterli.
