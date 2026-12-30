# 0381 — Hesabım lig sistemi (Aşama 1)

## Karar

- Haftalık lig puanı (LP), yedi lig (İlk Adım → Efsane), Europe/Istanbul pazartesi 00.00 haftası.
  Kurallar `packages/core/src/league/rules.ts` içinde sürümlüdür; haftada en fazla bir lig çıkılır ya da inilir.
- Puan yalnız sunucuda, gerçek işlemden yazılır: ürün kartı gösterilen sohbet turu, tamamlanan
  araştırma ya da link sonucu (5 + 2 LP), favori / ilk fiyat alarmı / iki gerçek ürünün karşılaştırması
  (3 LP). Günde 10, haftada 70. Aynı günün benzer sorgusu modelsiz imza ile elenir.
- Tekil hak ve tavan veritabanı benzersiz kısıtlarıyla korunur. `league_event` yalnız eklenir.
  Hafta sonuçları hareketlerden yeniden hesaplanır; geç gelen veri `revision` artırır.
- Zamanlayıcı yoktur: kapanış okuma sırasında yapılır; son 14 gün kaynak tablolardan uzlaştırılır.
- Puan hatası kullanıcı işlemini bozmaz. Yeni model çağrısı yoktur.
- Bayraklar: `LEAGUE_ENABLED=on` + `LEAGUE_USERS` (`*` = herkes), varsayılan kapalı.
  `LEAGUE_EXEMPT_WEEKS`: sistemin kapalı olduğu haftalar (düşüş yok).
- ManiPuan, çek dağıtımı ve parasal kampanya bu aşamada yoktur.

## Gerekçe

Zamanlayıcı ve ayrı olay hattı eklemeden, mevcut kayıtlardan doğrulanabilir ve geri alınabilir puan.

## Reddedilen alternatif

İstemciden puan olayı göndermek (taklit edilebilir); haftalık toplu kapanış işi (yeni zamanlayıcı,
kaçırılan koşuda yanlış lig).

## Sınırlar

- Sohbet puanı `CHAT_TURN_V3` anlık görüntüsüne bağlıdır.
- Karşılaştırmaların kalıcı kaynağı yoktur; kaçan karşılaştırma olayı uzlaştırılamaz.
- Kullanıcı koleksiyonu olmadığından "koleksiyona ekleme" favori olarak sayılır.

## Geri alma

`LEAGUE_ENABLED` kaldırılır: kart, sayfa, mobil uç ve puan yazımı durur; tablolar ve veriler kalır.
