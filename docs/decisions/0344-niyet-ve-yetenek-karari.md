# 0344 — Sohbette önce niyet: her mesaj ürün araması değildir

Tarih: 29 Aralık 2026 · Durum: kabul, bayrak arkasında pilot (`CHAT_NEED_ROUTING`, varsayılan kapalı)

## Sorun

Yorumlayıcının yalnız iki eylemi vardı (`clarify`, `search`). Bilgi sorusu, teşekkür, hava durumu ya da kiralık daire
isteği de şema gereği ürün aramasına dönüyordu; ikinci el ve "internetten ara" istekleri ise model görmeden, metindeki
kalıba bakılarak alışveriş aramasına gidiyordu. Model yanıt veremezse ham mesaj koşulsuz aranıyordu.

## Karar

1. **Aynı yorumlayıcı çağrısı** (ek çağrı yok) ilk alan olarak `need` üretir: `product_search`, `web_product_search`,
   `second_hand`, `information`, `web_research`, `conversation`, `unsupported`. Yeni eylem `reply`, aramasız cevaptır.
2. **Yetenek listesi** her turda hesabın gerçek bayrak ve izinlerinden kurulur (`need/capabilities.ts`); model yalnız
   listedekini vaat eder. Misafirde model çağrısı yoktur, yalnız katalog araması vardır.
3. **Sunucu denetimi:** `need` ürün istemiyorsa arama yapılmaz. `reply` metninde bağlantı ve dayanaksız fiyat içeren
   cümle gösterilmez. Kelime listesi ya da kategori kuralı yoktur.
4. `reply` turu `notice` mesajıdır: önceki ürünler ve `current_search_intent` değişmez, yeniden listelenmez.
5. **Canlı ürün ve ikinci el ilan araması** (0322, 0342) yönlendirme açıkken modelin niyet kararından SONRA koşar. Bu
   turlarda yorumlayıcı çağrısı yapılır (0322/0342'nin "model çağrılmaz" kısmı bu bayrakla değişir). İkinci el pilotunun
   kendi izin listesi ve davranışı aynıdır.
6. **Model cevabı yoksa** (tavan, bozuk çıktı, süzgeç) ham mesaj aranmaz. Arama yalnız niyet modelsiz de kesinse sürer:
   ürün sorusuna verilen seçenek cevabı, süren aramaya yalnız fiyat/sıra koşulu ya da kategori sözlüğünün (0133) kesin
   tanıdığı, soru olmayan ürün mesajı. Diğerinde nedeni söyleyen kısa metin gösterilir.
7. **Araştırma sonrası ürün kararı bağımsızdır:** araştırma yazarı aynı çağrıda `showProducts` döndürür; `false` ise
   katalogda ürün aranmaz ve kart çizilmez. Alan yoksa eski davranış sürer.

8. **Konu araştırması:** ürün modeli içermeyen teknoloji/olgu soruları da araştırılır. Planlayıcı aynı çağrıda `topic`
   ve diğer adlarını verir; konu, ürün modeli gibi alıntı doğrulamasından geçer. Önceden bu sorular `no_queries` ile
   hiç aranmadan bitiyordu ve altındaki ürün listesi bunu gizliyordu.

## Reddedilenler

- Yasak/izinli kelime listesi ve kategori istisnaları: her yeni konu için yeni kural ister, bağlamı anlamaz.
- Ayrı niyet sınıflandırıcı çağrısı: gecikme ve maliyet ekler; 0312 tek karar noktasını seçti.
- Hata hâlinde ham mesajı aramak: kullanıcıya ilgisiz ürün gösterir.

## Geri alma

`CHAT_NEED_ROUTING` kapatılır; istem, şema ve akış önceki hâline döner. Şema değişikliği yoktur.
Kapsam dışı: sağlayıcı hatasında tekrar deneme (ayrı çalışma).
