# 0315 — Asıl adda tür sözü zorunlu (çevre birimi, kulaklık, powerbank); powerbank gürültüsü; süpürge yedek parçası

Tarih: 2026-12-17

## Sorun

17 Aralık 30 sorguluk canlı ölçümde (`/yonetim/arama/tani`) üç ortak desen:

- **kulaklık:** ilk 8 sonuç telefon/laptop; başlıkta "(Kulaklık Hediyeli)" geçiyor. Hediye ifadesi asıl adı
  temizlediği için tür sözü asıl adda yok ama başlık ana ürün (kademe 0) sayılıyordu.
- **powerbank:** ilk 20'de yalnız 3 gerçek powerbank; "Powerbank Özellikli" kulaklık/saat, DIY hücre kutuları
  ("for Power Bank", 21700/18650), fan, ocak, router.
- **süpürge:** ilk 20'nin 11'i yedek parça (ana fırça, teker, fan motoru, sensör seti, batarya). Tür sözü
  ("Vacuum") başlıkta model adının yanında geçtiği için konumsal sınıf kuralları parçayı yakalamıyordu.

## Karar (kod düzeyi, sınıf değil: sınıf yüzeyleri sorguda da aranır, karar 0313)

1. **Asıl adda tür sözü zorunlu** (klavye, mouse, kulaklık, powerbank; yalnız ana arama kipinde, yalnız
   kullanıcı tür sözünü yazdıysa): asıl adında ("with" / "+" / "hediyeli" öncesi) tür sözü geçmeyen başlık
   kademe 1 olur (eleme değil). Telefon, laptop gibi türlerde uygulanmaz: "Samsung Galaxy S24" gerçek telefon.
2. **Powerbank gürültü koşulu:** "powerbank özellikli / function / feature", "for power bank", 21700 /
   18650 / 26650, raspberry, arduino, fan, ocak, saç düzleştirici, kafa lambası, router.
3. **Süpürge parça koşulu:** parça adı (ana fırça, fırça kapağı/yuvası, ön/arka teker, fan motoru, paspas
   tutucu, mop bezi, lds sensör, sensör seti, batarya, yedek parça) başlığın **son üç kelimesinde** ise.
   "Lidar Tarama Akıllı Süpürge" gibi özellik sözü ve "Çift Ana Fırça" gibi başlık ortasındaki özellik
   geriletilmez. Kullanıcı parça isteyen kelime yazdıysa ("fırça", "batarya", "yedek") uygulanmaz.

## Sınırlar

- Model adındaki `+` ("S10+") asıl adı keser (`titleHead`: `+` kutu içeriği ayracıdır); "S10+ ... Ana Fırça"
  gibi başlıkların parça kelimesi asıl adın dışında kalır ve yakalanmaz.
- "AirPods" gibi başlığında "kulaklık" geçmeyen gerçek kulaklıklar, "kulaklık" sorgusunda kademe 1 olur.
  "airpods" sorgusunda etki yoktur.
- Üretimde kod düzeyi kurallar deploy ile açılır; panelde yayın gerekmez (yalnız 0314'ün mouse sınıfı için).

## Reddedilen

Tür sözü zorunluluğunu bütün türlere uygulamak (telefon/laptop modellerinde tür sözü yok); parça listesini
sınıf yapmak (sorguda aranır).
