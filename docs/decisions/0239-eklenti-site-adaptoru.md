# 0239 — Eklentiyle toplamada site adaptörü

0118, 0221 ve 0230'u genişletir.

## Karar

- Eklentiyle toplanan her site `catalog-collection/site-adapter.ts` içinde tek bir `SiteAdapter`
  girdisidir. Aktarım, şablon, zamanlayıcı, yönetim istemcisi ve eklenti siteyi buradan bulur.
- Yeni site için ayrıca gerekir: çıkarıcı ve gerçek sayfa örnekli testler, `sources.ts` girdisi ve
  ortam bayrağı (varsayılan kapalı), `collection_source` satırı (izin dayanağı, `enabled=FALSE`),
  eklenti manifesti ve denetim (`audit.mjs`) listesinde açık, elle yazılmış eşleşme.
- 0118 sınırları her sitede aynıdır: yalnız `storage` izni, ek ağ isteği yok, engel ya da doğrulama
  sayfasında koşu durur ve aşılmaz, yalnız TRY.
- Açık koşuya başka sitenin sayfası karışmaz.

## Gerekçe

n11, PttAVM, Pazarama, Gratis ve Rossmann ile anlaşma bildirildi (kullanıcı beyanı, 4 Aralık 2026:
yazılı e-posta; belge incelenmedi). Her biri için Trendyol kodunu kopyalamak, kota ve güvenlik
kurallarının siteden siteye ayrışmasına yol açar.

## Reddedilen

- Site başına ayrı eklenti ya da kopyalanmış aktarım kodu.
- Manifest ve denetim listesini adaptör kaydından üretmek: yeni bir alan adının izinlere girmesi
  incelemede açıkça görülmelidir.
- Dolap ve Letgo (ikinci el) bu kapsamda değil; ayrı karar gerektirir.
