# 0279 — Ürün model kodu ile kimlik numarasının ayrımı

## Karar
- Modele, araştırmaya ve aramaya giden metin süzgeci (`queryContentIneligibility`) rakamları
  bağlama göre sayar. Harf içeren parçadaki rakamlar (`xc3131`, `wh-1000xm5`, `i7-14700k`) model
  kodudur ve toplama girmez; harfsiz parçalardaki ("123 456 789 01", IBAN grupları) rakamlar eskisi
  gibi en çok 8 olabilir.
- Belirsizlik gizlilik lehine çözülür: harf içeren tek parçada 6'dan fazla rakam (seri numarası),
  toplam 40'tan fazla rakam, ya da rakamla birlikte "seri no / IMEI / IBAN / kimlik / sipariş no /
  kart no" gibi kişiye ya da cihaza özgü numara bağlamı varsa sorgu engellenir.
- Depolama kapıları (`search_query_day`, etkinlik kaydı) varsayılan sıkı kuralda kalır; istisna
  yalnız `identifierOrSecretReason(q, { modelCodes: true })` ile ve yalnız modele/aramaya giden metin
  için açılır.
- Araştırma gizlilik nedeniyle atlanırsa (`ineligible_question`) kullanıcıya, içeriği tekrar
  etmeden, doğal bir not gösterilir; diğer "atlandı" nedenleri (gerek yok) gizli kalır.
- Ek model çağrısı yoktur; süzgeç saf ve deterministiktir.

## Gerekçe
Yönlendiricinin yeniden yazdığı soru ("Dyson V8 Absolute ve Philips 3000 Serisi XC3131 ...") toplam
9 rakam taşıdığı için "kimlik benzeri" sayıldı ve araştırma sessizce atlandı. Sony WH-1000XM5 ve
Intel i7-14700K soruları da aynı kuralla takılıyordu. 4000 gerçek katalog başlığında eski kural
%56,8'ini, yenisi %21,6'sını kimlik sayıyor.

## Reddedilen
- Marka/model listesi ya da sabit regex istisnası: her marka ve kategori için bakım ister.
- Katalog veya marka tablosuyla doğrulama: süzgeç eşzamanlı ve saf kalmalı; katalog besleme
  verisidir (saldırgan ya da hatalı kayıt gizlilik kararını gevşetebilir), her sorguda veritabanı
  okuması ekler, kataloğa girmemiş yeni modeli yine engeller.
- Modelle ayırt ettirmek: ek çağrı ve kişisel veriyi modele göndermek demektir (kural 1).

## Bilinen sınır
Rakamlar sözcüklerle bölünerek harfsiz parçalara yayılırsa toplam 8 sınırı eskisi gibi çalışır;
harfle birleşik kısa rakam gruplarında kimlik gizlemek mümkündür ve model kodundan ayırt edilemez
(her parçada en çok 6 rakam).
