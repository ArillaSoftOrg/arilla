# Mobil Trendler: ertelenen iOS bulguları

**Durum:** Beklemede. Ürün sahibi kararı (30 Aralık 2026): mobil geliştirmelere web sürümü
tamamlandıktan sonra başlanacak. Bu belge o güne kadar iş listesidir; karar belgesi değildir.

**Kaynak:** 30 Aralık 2026 incelemesi; `main` `f649734e`, iPhone 17 simülatörü (iOS 27.3, debug
derleme), üretim API'si. İşe başlarken web tarafı değişmiş olacağından her maddeyi yeniden doğrula.

Aynı incelemede bulunan ürün adresi 404 hatası (büyük harfli slug) düzeltildi ve bu listede değildir.

## Uyumlu bulunanlar

Aynı 25 koleksiyon; detaylarda 422 ürün yerleşiminde aynı liste ve sıra; fiyat, marka ve mağaza
sayısı aynı. 135 kartta yalnız başlık yazımı farklı (bakılan örneklerde "40ml" / "40 ml").

## Eksik işlevler

| Konu | Bulgu |
|---|---|
| Tematik vitrinler (0359) | `GET /api/mobile/v1/trends` yalnız düz liste döner; vitrin, üyelik yok |
| Öğrencilere Özel | Web'de bölüm; uygulamada koleksiyonlar düz listede karışık |
| Sezonluk | İnceleme günü web'de de görünmüyordu (taslak); yayınlanınca uygulamaya yansımaz |
| Kategori sekmeleri, Öne Çıkanlar | API'de ve uygulamada yok |
| Koleksiyon detayı | Kapak, kategori, ürün sayısı, paylaşım, "Keşfetmeye devam et", sezon notu yok |

## Hatalar (simülatörde görüldü)

1. **Yenileme göstergesi takılıyor.** Detaydan listeye dönünce dönen simge 25 saniyeden uzun kalıp
   içeriği aşağı itiyor; React tarafında `refreshing=false`. Muhtemel sebep: her odaklanmada çalışan
   yenilemenin `RefreshControl`'e bağlı olması (`apps/mobile/src/lib/useLoad.ts`, `ui/list.tsx`).
   Öneri: göstergeyi yalnız kullanıcı aşağı çektiğinde göster. Release derlemede denenmedi.
2. **Hata ekranı başlığın altında kalıyor.** "Yüklenemedi" metni üst çubuk ve saatle üst üste biner.
   Bulunamayan içerikte "Tekrar dene" yerine "Geri dön" daha anlamlı.

## Tema, yükleme, önbellek

- Koyu temada beyaz ürün fotoğrafları koyu karoda parlak dikdörtgen kalıyor. Web mat zemin kullanır
  (karar 0347); `mediaMat` belirteci mobilde tanımlı ama ürün kartında kullanılmıyor.
- Uygulama kapağın 1536 px ana dosyasını indiriyor (25 kapak toplam 3,8 MB); 480/960 px türevler
  hazır (960 px örneği 35 KB). Kapak odak noktası (0318, 0360) da uygulanmıyor.
- Liste ve ürün ızgarası `ScrollView` ile tek seferde çiziliyor; `FlatList` daha uygun.
- Veri yalnız bellekte; her odaklanmada yeniden çekiliyor, yeniden açılışta çevrimdışı içerik yok.
- Kaydırma konumu geri dönüşte korunuyor (takılan gösterge kadar kayar).

## Yayından kalkan ve takvimi biten koleksiyonlar

- Liste web ile aynı core okumasını kullanır; sonraki yüklemede gizlenir.
- Yayından kaldırılan detay API'de 404; ekran zaten açıksa eski içerik "Yenilenemedi" uyarısıyla
  kalır (koddan çıkarıldı, denenmedi).
- `TRENDS_SCHEDULE_POLICY=on` iken biten koleksiyonun doğrudan detayı açılır ama mobil API sezon
  notunu göndermez (koddan). Bayrağın üretimdeki değeri doğrulanmadı.

## Önerilen uygulama sırası

1. Takılan gösterge ve hata ekranı yerleşimi.
2. `GET /trends` ve detaya geriye uyumlu alanlar: kategoriler, vitrinler, üyelikler, ürün sayısı,
   sezon notu. Vitrin sıralama kuralı `apps/web/app/trendler/trend-page-model.ts` içindedir;
   kopyalama, `packages/core`'a taşı (CLAUDE.md kural 6).
3. Uygulamanın kendi tasarım diliyle: yatay kategori seçici, başlıklı vitrin şeritleri, ardından
   "Tüm koleksiyonlar". Web yerleşimi birebir kopyalanmaz.
4. Küçük kapak türevi, mat zemin, liste sanallaştırma.

## İncelemede denenmeyenler

"Mağazaya git" (üretimde tıklama kaydı üretir), çevrimdışı durum, elle aşağı çekip yenileme,
girişli kullanıcı, gerçek cihaz, büyük yazı boyutu, VoiceOver.

Ayrıca: mobil ürün yolu ASCII harf, rakam ve tire kabul eder. Teklif hattının `slugify`'ı
(`services/ingest/resolve/products.py`) Latin dışı harfleri koruyabilir; böyle bir adresin
üretimde var olup olmadığı bakılmadı.
