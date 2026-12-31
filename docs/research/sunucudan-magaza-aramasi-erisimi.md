# Sunucudan mağaza araması erişim ölçümü (30 Aralık 2026)

Soru: aramada bulunamayan ürün, sunucudan mağazada aranıp kataloğa eklenebilir mi?

Yöntem: üretim VPS'inden (`arilla-worker-1`), `ArillaBot/1.0` kimliğiyle, mağaza başına robots.txt denetimi ve
izin varsa tek arama isteği. Yönlendirme izlenmedi, engel aşılmaya çalışılmadı, veritabanına yazılmadı.

| Mağaza | robots.txt | Arama isteği | Sonuç |
|---|---|---|---|
| Hepsiburada | 403 | yapılmadı | kapalı |
| Trendyol | `/sr` yasak | yapılmadı | kapalı |
| n11 | 403 | yapılmadı | kapalı |
| PttAVM | izinli | 403 (doğrulama sayfası) | kapalı |
| Pazarama | 403 | yapılmadı | kapalı |
| Gratis | izinli | 200, 596 KB | ürün yok: HTML'de ürün bağlantısı ve ürün JSON-LD'si bulunmadı |
| Rossmann | arama yolu yasak | yapılmadı | kapalı |

Gratis'teki "TL" geçişleri site ayar metinleridir; sonuçlar sunucu HTML'inde yoktur.

**Sonuç:** ölçülen arama adresleriyle yedi mağazanın hiçbirinden sunucu tarafında arama sonucu alınamıyor.
Gratis ve Rossmann arama adresleri tahmindir (site adaptöründe arama yolu tanımlı değil).

## Sitemap ve ürün sayfası ölçümü (mağaza başına tek örnek)

| Durum | Mağazalar |
|---|---|
| Sitemap ve fiyatlı ürün sayfası açık | Gratis, Rossmann, IKEA, Karaca, D&R, Evidea |
| Sitemap açık, ürün sayfası 403 | MediaMarkt, Vatan, Koçtaş, English Home |
| robots.txt ya da sitemap 403/503 | Trendyol, Teknosa, Itopya, İncehesap, Decathlon, LCW, DeFacto, Boyner, Watsons, Sephora, Kitapyurdu, Çiçeksepeti, Amazon TR |
| Sitemap'te adres bulunamadı | FLO |

Kullanım şartları: Gratis ve IKEA'nın okunan hukuk sayfalarında kopyalama ya da otomatik erişim yasağı görülmedi
(izin de yok). Rossmann, Karaca, Evidea ve D&R için belirlenemedi (D&R metin isteğine 503 döndü).

## Talep ölçümü (31 Aralık 2026, salt okunur)

- `search_query_day`, 90 gün, boş sonuç veren sorgular: kulak üstü kulaklık (iki yazım, 1 Kasım), kablosuz olmayan
  oyuncu faresi (iki biçim, 8 Kasım), "ayakkabı", "hello", "gizliarama". Hiçbiri açık altı mağazanın alanında değil.
- Sohbet, 30 gün: 572 sonuç kaydının 6'sı `no_results`, 34'ü `timeout` ya da `partial`.

**Karar kapısı:** planın Aşama 0'ı burada durdu. Mağaza başına 100 sayfalık ölçüm yapılmadı.
