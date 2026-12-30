# 0351 — Ürün türü denetimi: aranan ürün, hammaddesi, aksesuarı ve parçası ayrılır

**Tarih:** 29 Aralık 2026 · **Durum:** kabul edildi · **Migration:** 0159 (yalnız sözlük verisi) ·
**Geri alma:** `SEARCH_TYPE_FIT=off`

## Sorun

"Gri yün kaban" araması kumaş, "beyaz pamuk elbise" oyuncak bebek, "ahşap kitaplık" kitap getiriyordu.
Metin kapısı yalnız kelimeye bakar ("Wool Fabric For Coat" kapıdan geçer), anlamsal adaylarda metin kanıtı
hiç yoktur ve hiçbir adım ürünün ne olduğunu sormuyordu.

## Karar

1. Tür bilgisi elle yazılmaz: kategori ağacındaki adların son kelimesi ("Saat Kordonu") ve sözlüğün eş
   anlam grupları kullanılır. İkisi süreç içi önbellektedir; ek model çağrısı ve toplu sınıflandırma yoktur.
2. Sonuçtan **çıkarılan** ürün: (a) türü yalnız hedef olarak anan ("for coat", "süpürge için"),
   (b) türü hiç anmayan ve kategorisi başka ailede olan, (c) başka bir türü adlandıran ve kategorisi o
   türü doğrulayan ürün.
3. Tek işareti olumsuz ürün çıkarılmaz, uygunların arkasına iner. Kategorisi boş ürün yalnız bu yüzden
   ne çıkarılır ne geriye iner.
   Türün yabancı karşılığı sözlükte yoksa Türkçe olmayan başlıkta "tür geçmiyor" kanıt sayılmaz; ağaçta
   bilinmeyen kategori de çelişki değildir.
4. Denetim bütün aday yollarındadır: tam, takma ad, bulanık, gevşetme ve geniş arama (`scoredCtes` +
   `searchByText`), anlamsal adaylar (`applySemanticServing`). Sohbet, ana sayfa ve misafir araması ortaktır.
5. Kural simetriktir: kumaş, kılıf, filtre ya da kordon istendiğinde beklenen tür odur. Tanınmayan bir baş
   isimde ("iphone 15") denetim uygulanmaz.
6. Renk karşılıkları (`search/colors.ts`) metin slotlarına eklenir. Üç ve daha çok kelimede yalnız kapıda ve
   sıralamada sayılır; aday taramasına eklenince sorgu 2-7 sn uzuyordu.
7. "-lık" ekli niteleyici amaç bildirir: "yün kabanlık kumaş" kumaş arar, kaban karşılıkları ("coat") niteleyici
   sayılır. Önceden bu sorgular boş dönüyordu.
8. Denetim yapılmayan durumlar: yalın sayıyla biten model adı ("New Balance 530"); ağaçta hep niteleyiciyle
   geçen ve en az 8 aileye yayılan kap adı ("çanta seti"; "kahve makinesi" gibi ikili ağaçtaysa denetlenir).
9. Sözlükte karşılığı olmayan tür adları eklenir (kumaş, palto, kitaplık, kartuş, keten).

## Reddedilen alternatifler

- Kategoriye özel yasak kelime listesi: her yeni ürün ailesinde yeniden yazılır.
- Yalnız kategoriye göre eleme: deri ceketlerin bir bölümü motosiklet kategorisindedir.
- "palto"yu ceket grubuna katmak: bütün ceket aramalarını 2-3 sn uzattı.

## Bilinen sınırlar

- Edat kullanmayan ve kategorisi boş hammadde ilanı ("Wool Fabric Suit Trousers Coat DIY") geriye iner, çıkmaz.
- Ağaçta ve sözlükte adı olmayan türlerde denetim yoktur.
- "Perdelik kumaş" artık boş dönmez ama isabeti düşüktür: sözlükteki "blind" karşılığı "blind box" ürünlerini de getirir.

## Ek (30 Aralık 2026): renk eşdeğerleri yalnız sonuç az kalınca

**Karar:** Metin araması önce yazılan renk kelimesiyle koşar. Toplam 24'ün altında kalırsa aynı arama renk
eşdeğerleriyle ("gri" ~ "grey") bir kez daha koşar; daha çok sonuç veren kalır. Kural Postgres sağlayıcısındadır,
gevşetme adımlarından önce uygulanır.

**Gerekçe:** Eşdeğerler her aramada aday toplamayı katlıyordu. Üretimde salt okunur ölçüm (aday sorgusu, sıcak
önbellek): "kırmızı kazak" 51 ms -> 1,4 sn, "siyah elbise" 16 ms -> 278 ms.

**Bedeli:** Türkçe kelimeyle yeterli sonuç varsa yalnız yabancı dilde rengi yazan ürünler metin aramasına girmez
(anlamsal adaylar etkilenmez). Sonuç az olduğunda süre iki aramanın toplamıdır.

**Reddedilen:** Renk kolunu tek koşulda birleştirmek (belirgin kazanç yok); rengi indekssiz süzmek
("mor perde" 14-17 sn).

## Ek (30 Aralık 2026): özellik olarak sayılan tür ve "with ... for" kumaş başlıkları

**Karar:** Türkçe "X ile" ve "X özellikli / özellikleriyle" de İngilizce "with X" gibi ürünün özelliği sayılır ("ile
uyumlu" hariç). "for" öncesi okunurken "with" başlığı kesmez.

**Ölçüm:** Üretimden salt okunur alınan 638 başlıkta 8 karar değişti, sekizi de doğru yönde (6 süpürge, 1 kumaş,
1 hoparlör). Aynı katalog üzerinde `bench:search` isabet ölçümü yapılmadı.

**Kalan:** Özellik listesinde yalın "Hepa Filtre" yazan süpürgeler, "for" içermeyen ölçüyle satılan kumaşlar.


## Ek: evcil hayvan için satılan ürün

"Pet Coat" mont adını taşır ve kategorisi boş olabilir; yukarıdaki iki işaret onu uygun sayar. Sorgu hayvandan
söz etmiyorsa, başlığı hedefin hayvan olduğunu açıkça söyleyen ürün ("for dogs", "pet coat", "evcil hayvan",
"köpek giysisi") elenmez, tek işareti olumsuz ürün gibi geriye iner (`search/pet-products.ts`). Tek başına
"kedi"/"dog" baskı ya da desen olabildiği için sayılmaz. Bu kısa liste, kategoriye özel yasak listesi reddinin
bilinçli ve dar bir istisnasıdır: kural bütün ürün türlerinde aynıdır ve yalnız sırayı değiştirir.
