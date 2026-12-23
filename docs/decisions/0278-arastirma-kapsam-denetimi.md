# 0278 — Araştırma kapsam denetimi ve ölçü ayrımı

## Karar
- İstenen bir markadan model adayı çıkmazsa o marka için ayrıca aranır ve aday seçimi yinelenir.
- Toplamadan sonra kapsam denetimi okuyucu modele sorulur: önemli eksik varsa hedefli sorguları o
  yazar. Marka ya da ürün başına sabit ürün/kaynak sayısı yoktur. Süre yetmiyorsa tur atlanır.
- Kanıtı bulunamayan marka, ürün ve ölçüt rapora sunucu tarafından yazılır (`gaps`) ve cevap
  metninin sonunda başlıksız, doğal cümleyle gösterilir (karar 0277 görünümüyle uyumlu).
- Farklı büyüklükler (W/AW, puan/ölçü, süre/hacim) aynı satırda ve çelişki olarak gösterilmez.
  Alıntı başka büyüklüğü adlandırıyorsa (şarj süresi, enerji tüketimi) özellik adı alıntıya uyar.

Model çağrısı sayısı 0273'teki 18 sınırı ve günlük 5 USD tavanı içinde kalır.

## Gerekçe
Canlıda iki marka istenen araştırma yalnız birini inceledi; "şarj süresi 3 saat" pil ömrü diye
tabloya girdi; özellik adları kaydedilirken "ı" harfi "i" oldu.

## Reddedilen
- Marka başına zorunlu ürün/kaynak kotası: süreyi ve maliyeti sabitler, soruya uymaz.
- Kategoriye özel özellik sözlüğü: her kategori için elle bakım ister.
