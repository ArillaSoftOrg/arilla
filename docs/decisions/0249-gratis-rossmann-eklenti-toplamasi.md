# 0249 — Gratis ve Rossmann eklenti toplaması

0239 üzerine kurulur. (Kod yorumlarındaki "0243" bu karardır.)

## Karar

- JSON-LD ve ekranda görünen fiyat öğeleri okunur; ek ağ isteği ve `eval` yoktur.
- Mağaza kartı fiyatı (Gratis "Gold&Platinum", "Rossmann Card ile") ne satış ne sepet fiyatı
  olarak kaydedilir. Kart etiketinden önce tek tutar yoksa kayıt alınmaz; sıradan indirimde üstü
  çizili iki tutar görünen kart bu yüzden düşebilir.
- Ürün sayfasında görünen fiyat JSON-LD fiyatıyla aynı olmalıdır.
- GTIN ve satıcı alınmaz; liste kartında marka (Gratis) ve kategori yoktur. Sayfalama
  parametresi doğrulanmadığı için yoktur.
- İzin: kullanıcı beyanı (4 Aralık 2026), Trendyol ile aynı koşullar; belge incelenmedi.

## Risk

Görünüm sınıfları değişirse okuma bozulur. Örnekler tek kategori (ruj) ve birer ürün sayfasıdır;
indirimli (kart dışı) ürün görülmedi.

## Açılış adımları

`feeds ensure-merchant --profile grtcollect:gratis` / `rsmcollect:rossmann`,
`GRATIS_COLLECTION_ENABLED` / `ROSSMANN_COLLECTION_ENABLED`, `collection_source.enabled=TRUE`,
eklentiyi güncelleme, tek sayfayla ilk koşu.
