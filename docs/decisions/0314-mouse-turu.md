# 0314 — Mouse bir cihaz türüdür; bilgisayar setleri ve "fare" oyuncakları mouse'un önüne geçmez

Tarih: 2026-12-17

## Sorun

30 sorguluk canlı ölçümde (`/yonetim/arama/tani`, ham veri: baseline-2026-12-17.json) "mouse" aramasının
ilk 20 sonucunda gerçek mouse yoktu: 3 kedi oyuncağı ("Kedi Fare Yakalama", sözlük "fare"yi mouse'a
bağlar) ve 17 bilgisayar/laptop (başlığında klavye+mouse paketi). Kural motorunda `mouse` bir tür değil,
yalnız `peripheral` sınıfının kelimesiydi; sorgu bu yüzden aksesuar kipine düşüyor ve hiçbir şey
aşağı itilmiyordu (karar 0313 ile aynı kök neden).

## Karar

1. `mouse` türü (tam kelime `mouse`/`mice`; kök eşleşme yok, `mousepad` tür sayılmaz).
2. Sınıflar: `desk_pad`, `decal` (mevcut), yeni `mouse_part` (feet/skate, grip tape, bungee, wheel,
   micro switch, shell, cable, sensor).
3. Kod düzeyi gürültü koşulu (`MOUSE_NOISE_CLAUSE`): bilgisayar özellik sözcükleri (Intel Core, Ryzen,
   RTX, SSD, Win11...) ve evcil hayvan sözcükleri (kedi, köpek, evcil, pet, oyuncak). Sınıf değil:
   sınıf yüzeyleri kullanıcının sorgusunda da aranır (0313).
4. Çevre birimi türleri (klavye, mouse) yalnız başka cihaz türü yokken baş tür olur ("laptop mouse"
   bugünkü gibi laptop).
5. Çevre birimi türü, birden çok kelimelik bir sınıf ifadesinin içinde kalıyorsa tür sayılmaz ("mouse pad",
   "klavye kılıfı", "keyboard cover"): sorgunun kendi aradığı ürün aşağı itilmesin. Bu koruma karar 0313'ün
   klavye türüne de uygulanır.

## Sınırlar

- "fare" kelimesinin (kemirgen / mouse) sözlükteki anlamı bu kararın konusu değil; kedi oyuncakları
  yalnız "mouse" sorgusunda aşağı iner.
- Üretimde yeni tür ve sınıf için yönetim panelinde "Yerleşik seti taslağa al" ve yayın gerekir.
- Mouse sonuçlarında 21. sıradan sonrası (gerçek mouse ve olası parça kirliliği) henüz görülmedi.
