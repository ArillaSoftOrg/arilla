# 0340 — Fotoğrafta önce tam ürün, sonra benzerleri

## Karar

- Fotoğraflı turda niyet çağrısının çıktısına `image_identity` (marka, model, görünen ürün adı, güven)
  eklenir. Yeni çağrı yoktur.
- Güven `high` ve en az iki sözcüklü bir ürün adı varsa niyete `exactQuery` yazılır.
- Benzerler araması genel kalır: marka/model sözcükleri sorgudan sunucuda ayıklanır (kullanıcı
  yazmadıysa). İki arama paralel koşar.
- Tam ürün, genel arama hattından değil doğrudan başlık indeksinden bulunur (29 Aralık 2026 ek; hat
  üretimde 8 sn sınırını aşıp kademeyi düşürüyordu, doğrudan sorgu 1-25 ms). Aksesuar başlıkları elenir;
  yalnız TL teklifi olan ürünler taranır. Yalnız başlığı tüm sözcükleri taşıyan kayıtlar "tam ürün"
  kademesine girer, ardından bugünkü benzer sonuçlar gelir.
- Kademe yalnız dengeli sıralamada ve ilk sayfada uygulanır. Fiyat sıralaması değişmez.
- Tam ürün sorgusu en çok 3 sn sürer; hata ya da zaman aşımında benzer sonuçlar aynen gösterilir.
- Kullanıcının yazdığı koşullar (bütçe, renk, beden) iki aramaya da uygulanır.
- Ürün tanınan fotoğraf turunda yalnız kullanıcının yazdığı renk sert filtre olur; fotoğraftan tahmin
  edilen renk elemez (başlığında renk yazmayan asıl ürün eleniyordu), sorgu metninde kalır ve tam ürün
  kademesinde adında o renk geçenler önce gelir.

## Gerekçe

Model markayı "emin değilsen yazma" kuralıyla niyete koymuyordu; fotoğraftaki Nike modeli sonuç
listesinde hiç yoktu.

## Reddedilen alternatifler

- Markayı doğrudan sert filtre yapmak: yanlış tanımada liste boşalır.
- İkinci bir model çağrısıyla kimlik çıkarmak: maliyet ve gecikme.
