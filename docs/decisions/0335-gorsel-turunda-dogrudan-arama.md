# 0335 — Görsel turunda doğrudan arama

## Karar

- Fotoğraflı turda tek ve tanınabilir bir hedef ürün varsa arama hemen başlar. Eksik tercih
  (konsantrasyon, direnç seviyesi, sürüm) aramayı durdurmaz.
- Modelin önerdiği soru, sonuçların altında dokunulabilir öneri olarak gösterilir. Dokunmak metni
  yalnız mesaj kutusuna yazar; model çağrısı yapmaz.
- Soru yalnız hedef tanınamadığında ya da fotoğrafta birden fazla hedef olduğunda sorulur.
- Görsel turunda genel rehber (0308) istenmez ve üretilmez. Bu, 0308'deki "görsel sorusu engelleyici
  kalır" davranışının yerine geçer.
- Fotoğrafla yazılan talimat (bütçe, renk, beden, marka, amaç) niyete girer.
- "Atla" ve seçenek dokunuşu yeni konu sayılmaz; sorulmuş soru kaydı silinmez.

Metin sohbeti değişmez. Ek model çağrısı yoktur.

## Gerekçe

Üretimde denenen dört fotoğrafın üçünde soru aramayı engelledi; "Atla" bir sohbette aynı soruyu
yeniden sordurdu ve ürün hiç listelenmedi.

## Reddedilen alternatifler

- Soruyu koruyup yanına sonuç koymak: ekran yine soruya odaklanır.
- Görsel embedding ile eşleştirme: ayrı bir aşamadır (maliyet ve indeks işi), bu kararın kapsamı değil.
