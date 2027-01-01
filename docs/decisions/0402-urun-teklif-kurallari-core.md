# 0402 — Ürün teklif kuralları `packages/core`'da

**Tarih:** 1 Ocak 2027. **Durum:** 1. aşama (mobil P1 planı kullanıcı onaylı).

## Karar

- Web, iOS ve Android için tek iş mantığı: ürünün teklif, fiyat, stok, kargo, kur, varyant ve
  fiyat geçmişi kuralları `packages/core/src/product/product-offer-view.ts` içindedir.
  `getProductOfferData` okur, `buildProductOfferView` karar verir. İstemciler bu kuralları
  yeniden yazmaz; yalnız çizer.
- Görünüm yapı döner (kuruş tutarları, teklifler, varyant satırları, başlık türü). Teklif
  cümleleri `apps/web/app/lib/offer-copy.ts` içindedir; web sayfası ve mobil API aynısını okur.
- Farklı varyantların teklifleri kıyaslanmaz (karar 0033): seçim yokken fark ve "en uygun" yoktur.
- Web ürün sayfasının görünümü ve davranışı bu taşımayla değişmez. Migration ve API değişikliği yoktur.

## Gerekçe

Kurallar sayfa dosyasında durduğu için (CLAUDE.md kural 6'ya aykırı) mobil API kendi basit
listesini kuruyordu: stoğu bilinmeyen teklif "Stokta yok", farklı boyutlar tek listede,
yalnız yurt dışı teklifi olan üründe fiyat yok.

## Reddedilen alternatif

Aynı kuralları mobil API'de ikinci kez yazmak: iki kopya ayrışır.
