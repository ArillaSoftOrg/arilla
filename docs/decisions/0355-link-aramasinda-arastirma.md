# 0355 — Link aramasında da araştırılmış cevap

## Karar

- Sohbette ürün linki, araştırma açıkken (`CHAT_DIRECTOR` + `CHAT_RESEARCH`) araştırılır: ürün anlatılır ve
  benzer alternatifler açıklanır. Link turunun kendisi modelsiz kalır (0090).
- Araştırma, ürün adı belli olunca sohbet okunurken bir kez kuyruğa yazılır (tercih turu ve 10 dakikadan eski
  mesaj yeni koşu açmaz).
- Ad sayfanın başlığı + markasıdır. Sayfa okunamadıysa (engel, robots, zaman aşımı, işçi yanıt vermedi)
  yapıştırılan adresteki ürün adı kullanılır (0334) ve hata bloğu yerine araştırılan cevap gösterilir.
- Başlık araştırmaya ek süzgeç ve "güvenilmeyen veri" işareti olmadan verilir (ürün sahibinin kararı).
  Araştırmanın tüm sorulara uygulanan kişisel veri denetimi aynen durur.
- Kartlar metinden sonra gelir; tavanlar ve `api_usage` değişmez.

## Kabul edilen risk

Satıcı ürün başlığına talimat gizlerse araştırma metni etkilenebilir; kaynak alıntısı denetimi azaltır,
engellemez.

## Reddedilen alternatifler

- Engelli sitenin korumasını ya da robots kuralını aşmak: yapılmaz (0035).
- Başlığı süzmek ya da güvenilmeyen veri olarak işaretlemek: ürün sahibi istemedi.

## Bilinen sınırlar

- Adresinde ürün adı olmayan engelli link (kısa link, yalnız kimlik) araştırılamaz.
- Araştırmadaki kartlarla link sonuçları aynı ürünü iki kez gösterebilir.
