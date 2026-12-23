# 0242 — Pazarama eklenti toplaması

0239 üzerine kurulur.

## Karar

- Gömülü veri (`window.__NUXT__`) kod çalıştırmadan okunamıyor; eklentide `eval` yasak kalır.
  Açık sayfada görünen fiyat öğeleri ve JSON-LD okunur. Ek ağ isteği yoktur.
- "Sepette" fiyatı sepet fiyatıdır; satış fiyatı üstündeki fiyattır. Etiket olmadan iki fiyat
  görülürse kayıt alınmaz.
- Ürün sayfasında görünen son fiyat JSON-LD fiyatıyla aynı değilse kayıt alınmaz.
- Kimlik adresteki `-p-<kod>`; GTIN alınmaz. Liste sayfalaması `?sayfa=N`.
- İzin: kullanıcı beyanı (4 Aralık 2026), Trendyol ile aynı koşullar; belge incelenmedi.
- Liste kartında marka, satıcı ve kategori yoktur.

## Risk

Görünüm sınıfları (`text-4xl`, `data-testid`) değişirse okuma bozulur: kayıt düşer ya da koşu
durur; ürün sayfasında JSON-LD denetimi yanlış fiyatı engeller. Liste kartında bu denetim yoktur.

## Açılış adımları

`feeds ensure-merchant --profile pzrcollect:pazarama`, `PAZARAMA_COLLECTION_ENABLED=true`,
`collection_source.enabled=TRUE`, eklentiyi güncelleme, tek sayfayla ilk koşu.
