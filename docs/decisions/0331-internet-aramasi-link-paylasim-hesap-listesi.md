# 0331 — İnternet araması, sohbet linki ve paylaşım için hesap listesi

**Tarih:** 27 Aralık 2026 · **Durum:** kabul edildi

## Karar
`WEB_SEARCH_USERS`, `CHAT_LINK_USERS`, `CHAT_SHARE_USERS` eklenir. Ana bayrak ve hukuk bayrağı yine
gerekir; liste boşsa özellik kimseye açılmaz, `*` herkese açar. Paylaşımda liste yalnız bağlantı
oluşturma ve genişletmeyi sınırlar; oluşturulan bağlantı herkesçe açılabilir, iptal her zaman çalışır.
Canlı alışverişte mevcut `CHAT_LIVE_USERS` kullanılır. İlk açılış yalnız ürün sahibinin hesabıdır.

## Gerekçe
Bu üç özelliğin yalnız genel aç/kapa bayrağı vardı; tek hesapta denemek mümkün değildi.

## Reddedilen alternatif
Yalnız admin rolüne bağlamak: diğer özelliklerin kimlik listesi deseninden ayrılır.

## Ek — 27 Aralık 2026: herkese açılış
Ürün sahibi hukuki onayı bildirip dört listeyi de (`CHAT_LIVE_USERS`, `WEB_SEARCH_USERS`, `CHAT_LINK_USERS`,
`CHAT_SHARE_USERS`) `*` yaptırdı; "herkese" = tüm hesaplar. Yüksek test kotası ve yönetim paneli değişmedi.
Aynı gün: `*` girişsiz ziyaretçiyi de kapsar (internet araması; IP başına 8/saat, 30/gün, günde toplam 300).
Link ve paylaşım zaten oturum ister.
