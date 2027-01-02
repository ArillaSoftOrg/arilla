# 0420: "Bunun ikinci eli" isteğinde ürün sohbetten çözülür

## Karar

İkinci el turunda (karar 0342, 0344) "bunun", "onun", "aynısı", "ikincisi" gibi gösterme sözcükleri arama sorgusu
olmaz. Ürün şu sırayla çözülür (`chat/listing-reference.ts`, model çağrısı yok, web ve mobil ortak):

1. Mesajda yazılı ürün.
2. Sıra sözcüğü varsa son gösterilen listedeki o ürün.
3. Önceki aramada tek bir model varsa o arama.
4. Gösterilen ürünlerin tamamı aynı modelse o model.

Birden fazla farklı ürün ya da hiç ürün yoksa arama yapılmaz; kullanıcıya marka ve model sorulur. Sonraki mesajda
model adı ya da sıra sözcüğü gelirse ilan araması sürer.

## Gerekçe

Üretimde "Sony WH-1000XM5" sohbetinde "bunun ikinci el ilanlarını göster" mesajı "bunun" kelimesini aradı ve ilgisiz
ilanlar gösterdi: dolgu sözcükleri ayıklanınca kalan "bunun" boş sayılmadığından sohbet bağlamı hiç okunmuyordu.

## Reddedilen alternatif

Modelden çözümlenmiş ürün adı istemek: model de niyete "bunun" yazabiliyor ve belirsizlikte tahmin eder.
