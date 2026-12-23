# 0240 — n11 eklenti toplaması

0239 üzerine kurulur.

## Karar

- n11 ürün ve liste sayfaları, yöneticinin açtığı sayfadaki `window.model` nesnesinden okunur.
  Oturum belirteci ve alıcı alanları okunmaz.
- Satış fiyatı koşulsuz fiyattır. "Sepette" fiyatı ayrı saklanır; ürün sayfasında koşulsuz fiyat
  bulunamıyorsa kayıt alınmaz.
- Kimlik ürün adresinin sonundaki sayıdır; teklif ürün başınadır (Trendyol ile aynı).
- İzin: kullanıcı beyanı (4 Aralık 2026), Trendyol ile aynı koşullar; belge incelenmedi.
- Kaynak kapalı gelir: `collection_source.enabled=FALSE` ve `N11_COLLECTION_ENABLED`.

## Reddedilen

- JSON-LD `offers.price`: sepette indirimini satış fiyatı gibi verir.
- Sunucudan istek atmak.

## Açılış adımları (dağıtımdan sonra)

1. `python -m feeds ensure-merchant --profile n11collect:n11`
2. `web.env`: `N11_COLLECTION_ENABLED=true`, web yeniden oluşturulur.
3. Sahip rolle `UPDATE collection_source SET enabled = TRUE WHERE source = 'n11'`.
4. Eklenti yeniden derlenip yöneticinin tarayıcısında güncellenir (0.5.0).
5. İlk koşu elle ve tek sayfayla; fiyatlar sayfadakiyle karşılaştırılır.

## Ek (5 Aralık 2026, ilk canlı deneme)

Sepet indirimi gömülü veride satış fiyatı gibi duruyor. Liste: `mallDiscountAsCheckoutDiscount`
ise `displayPrice` sepet fiyatıdır, satış fiyatı `oldPrice`. Ürün sayfası: ham veride işaret yok;
ekrandaki "SEPETTE" etiketi okunur. Üstü çizili değer (JSON-LD `ListPrice`) varsa ve etiketle
doğrulanamıyorsa ürün sayfası kaydı alınmaz (sıradan indirimli ürün liste sayfasından gelir).
