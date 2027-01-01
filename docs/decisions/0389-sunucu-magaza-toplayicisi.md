# 0389: Sunucu mağaza toplayıcısı (pilot, 7 mağaza)

Tarih: 31 Aralık 2026. Ölçüm 30-31 Aralık 2026.

## Karar

- VPS'te çalışan bir toplayıcı, mağazanın kendi site haritasından ürün adreslerini indeksler, ürün sayfasındaki
  yapılandırılmış veriyi (JSON-LD) okur ve mevcut aktarım hattına (`collection_run` -> `catalog_intake_record` ->
  `feeds auto-import`) verir. Ayrı yazma yolu yoktur.
- Pilot: Gratis, Koton, Beymen, Dermoeczanem, D'S Damat, King, Fakir.
- Üçüncü taraf veri sağlayıcısı ve harici model kullanılmaz. Toplayıcı kabında bunların anahtarı yoktur; HTTP
  taşıyıcısı yalnız mağazanın kendi alan adlarına (ve mağazanın bildirdiği site haritası adresine) bağlanır.
- Erişim engeli aşılmaz: robots.txt'e uyulur, 401/403/429/503'te mağaza 24 saat durdurulur; proxy, tarayıcı
  taklidi, başsız tarayıcı yoktur. İstek aralığı en az 4 sn, mağaza başına günde en çok 5.000 sayfa.
- Kapalı gelir: `CRAWL_STORES` boşsa ve `collection_source.enabled` false ise hiçbir istek atılmaz.

## İzin dayanağı

Mağaza izni **yoktur**. Yeni altı kaynağın dayanağı `terms_silent_accepted`: yayımlanan metinlerde yasak maddesi
otomatik taramayla bulunmadı; hukuk incelemesi yapılmadı; riski işletici kabul etti (31 Aralık 2026, kullanıcı
onayı). Bu, mağazanın izni ya da görsel kullanım hakkı değildir. Mağaza itiraz ederse kaynak kapatılır.
Yasak maddesi bulunan mağazalar yazılı izin olmadan eklenmez.

Bu karar 0117 §1 / 0220 / 0230'un "sunucu mağazaya istek atmaz" sınırını yalnız bu mağazalar için değiştirir.
Pazaryeri toplaması (Hepsiburada, Trendyol, n11, PttAVM, Pazarama) tarayıcıda kalır.

## Reddedilen

- SerpApi, Google Shopping, Kelkoo, Exa, Admitad: kullanıcı kararı (bağımsız altyapı).
- Mağaza arama sayfalarını sorgulamak: robots ya da 403 ile kapalı.
- Ayrı ürün yazma hattı: mevcut aktarım hattı kimlik, fiyat geçmişi ve yayın kurallarını zaten uyguluyor.

## Gratis koşu kotası

Gratis sunucu kayıtları mevcut `gratis` kaynağına yazılır ve onun koşu kotasını (haftada 100, ayda 400) tarayıcı
toplamasıyla paylaşır. Politika gevşetilmez; toplayıcı Gratis için 6 saatte en fazla bir koşu açar (günde ~400
sayfa). Diğer altı mağaza günde en çok 5.000'er sayfa okur.

## Fiyat doğrulaması (31 Aralık 2026, gerçek sayfalar)

Yapılandırılmış veri fiyatı ekrandaki satış fiyatıyla karşılaştırıldı. Koton, Beymen, King, Fakir ve
Dermoeczanem'de aynı; Gratis'in yarı fiyatı ve Beymen'in kart fiyatı koşulludur, satış fiyatı sayılmaz.
**D'S Damat'ta yapılandırılmış veri indirimsiz fiyatı verir**; toplayıcı indirimli fiyatı sayfadan okur, indirim
görünüp okunamazsa o sayfayı kaydetmez (`Store.discount`). Yeni mağaza açılmadan önce aynı karşılaştırma yapılır.

## Talep modu

`PRODUCT_DEMAND=on` iken `/?q=` ve sohbette sonuç boşsa ya da yalnız yakın ürünler gösteriliyorsa (`fallback`;
zaman aşımı sayılmaz), kişisel veri süzgecinden geçen ürün
metnini `product_demand`'a yazar (kullanıcı/oturum/IP yok). Kuyruk Redis değil bu tablodur: toplayıcı on dakikada
bir okur, ayrı bir bağlantı ve kaybolabilir ikinci bir durum gerekmez. Kullanıcıya "ekleyeceğiz" denmez.

## Açma sırası (her adım ayrı onay)

1. Dağıtım (migration 0174).
2. `env/crawler.env` (`CRAWL_STORES`) ve `collection_source.enabled = TRUE`.
3. `docker compose --profile crawl run --rm crawler python -m collect.stores index`, sonra tek mağazayla `run`.
4. `store-crawl-timers install --confirm`.
5. `web.env` `PRODUCT_DEMAND=on`.

## Açık kalanlar

Yönetim paneli ekranı; yeni mağazaların kategori sınıflandırması (karar 0243 gereği ayrı onay); gerçek sohbette
kabul testi; kullanıcıya gösterilecek "arıyorum" mesajı.
