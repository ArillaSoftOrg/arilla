# 0334 — Sohbet linki: sayfa okunamadığında adresten arama, ilan eşleşmesi, seçenek ayrımı

**Tarih:** 27 Aralık 2026 · **Durum:** kabul edildi

## Bağlam

Üretim worker'ından gerçek adreslerle ölçüldü (kataloğa yazmadan): Trendyol JSON-LD ile okunuyor;
Hepsiburada `robots_disallowed`, Amazon TR `HTTP 503`. Son ikisinde sohbet yalnız hata gösteriyordu.

## Karar

1. **Sayfa okunamazsa yapıştırılan adresin metni kullanılır.** Mağazaya ek istek yapılmaz; robots ve
   engeller aşılmaz (0014, 0035 aynen). Addaki sözcüklerle katalogda metin araması yapılır ve bu
   açıkça söylenir. Hak harcamaz (başarısız istek zaten iade edilir). `WEB_SEARCH_USERS` içindeki
   hesapta aynı ad, mevcut internet ürün aramasına (0102) da verilir. Engelli/geçersiz adres ile hak
   ve hız redlerinde yapılmaz.
2. **İlan kimliği "aynı ürün" kanıtıdır** (`url`): adresteki Trendyol/Hepsiburada/Amazon ilan kimliği
   `(merchant, offer.external_id)` ile eşleşirse o ürün gösterilir.
3. **Farklı seçenekler ayrı başlıkta:** aynı seri/modelin farklı renk, kapasite ya da bedeni
   başlıktan belirleyici kurallarla ayrılır; "aynı ürün" iddiası değildir.
4. Google Shopping canlı araması (0322-0324) link akışına BAĞLANMADI: kredi maliyeti ve doğrulanmamış
   ticari kullanım hakkı ayrı bir karardır.

## Reddedilen alternatifler

- robots.txt'yi ya da mağaza engelini tarayıcı taklidiyle aşmak: 0014 ve 0035'e aykırı.
- Adresten çıkan adı "aynı ürün" saymak: ad kimlik kanıtı değildir.

## Açık

- Worker, katalogda zaten olan bir Trendyol ilanı için yol biçimli `external_id` ile ikinci bir
  teklif yazabiliyor (katalog teklifleri sayısal kimlik kullanıyor). Ayrı iş.

## Ek 1 — Ana sayfada tek başına link

Sohbet linki açık hesapta (`CHAT_LINK_ENABLED` + `CHAT_LINK_USERS`) ana kutuya yalnız link
yapıştırmak da sohbet açar; diğerlerinde `/sohbet/link` davranışı sürer. 500 karakteri aşan link
mesaj sınırında kesileceği için link sayfasına gider.

