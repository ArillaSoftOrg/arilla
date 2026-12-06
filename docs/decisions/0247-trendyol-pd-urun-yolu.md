# 0247 — Trendyol `/pd/` ürün yolu

**Tarih:** 7 Aralık 2026 · **Durum:** kabul edildi (kullanıcı isteği). **İlişkili:** 0118, 0232.

## Bağlam
Deneme koşusu #24'te 30 adresin 10'u okundu; HP Z2 ve Dell Vostro sayfaları Trendyol tarafından
`/pd/<marka>/<slug>-p-<id>` yoluna yönlendirildi. Kanonik adres kalıbı iki yol parçası beklediği için
sayfa "tanınmayan" sayıldı ve sessizce atlandı (kayıt ve hata yok).

## Karar
`canonicalTrendyolProductUrl` `/pd` önekini kabul eder ve atar; kanonik biçim `/<marka>/<slug>-p-<id>`
olarak kalır (kayıtlı adresler, tekilleştirme ve sunucu doğrulaması değişmez). Eklenti 0.8.2.

## Reddedilen
Kanonik biçimi `/pd/...` yapmak: mevcut tekliflerin adresleri ve `trendyolCanonical` doğrulaması bozulurdu.

## Not
Atlanan sayfa sessiz kalıyor; ayrı bir uyarı eklenmedi. Eklenti yeniden yüklenmeden düzeltme etkisizdir.
