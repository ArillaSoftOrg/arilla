# 0297 — Çok kelimeli ifadenin anlamı ve dahili fan ayrımı

## Karar

- Slot kurucu (`buildTextSlots`): sözlükteki çok kelimeli ifadenin son kelimesi aynı grupta tek başına
  duruyor ve düşen kelimesi başka bir grubun terimi ise ifade tek slota indirilmez ("laptop soğutucu",
  "telefon tutucu", "phone holder"). Cihaz ve ürün türü ayrı zorunlu slotlardır. "cep telefonu",
  "eau de parfum" tek slot kalır. İstisna listesi eş sesliler içindir ("batarya musluk").
- "notebook" yalnız niteleyici konumunda laptop sayılır; tek başına defter anlamı korunur.
- Laptop soğutucu aramasında dahili fan / yedek parça başlıkları geri sıraya alınır (kural motoru,
  `INTERNAL_FAN_CLAUSE`). Sorguda fan, CPU/GPU, işlemci veya parça sözü varsa uygulanmaz ve laptop parça
  ile soğutucu aksesuar kuralları da o sorguda devre dışıdır.

## Gerekçe

13 Ara ölçümü: AliExpress'te ~913 laptop soğutucu pad/stand varken "laptop soğutucu" hiçbirini
göstermedi; "laptop" şartı eşanlamlıya indirilirken kayboluyordu.

## Reddedilen alternatif

- Sözlük satırını yalnız silmek: aynı hata "telefon tutucu" gibi ifadelerde ve ileride eklenen
  satırlarda sürerdi.
- Sorguya özel kural ya da ikinci bir çeviri/arama katmanı.
- Aday penceresi ve yurt dışı çarpanı: sonraki görev.
