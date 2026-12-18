# 0313 — Klavye bir cihaz türüdür: başlıkta "keyboard" ödünç alan ürünler klavyenin önüne geçmez

Tarih: 2026-12-17

## Sorun

Canlı sohbette "klavye arıyorum → Ofis ve günlük" turunda ilk sayfada gerçek klavye yoktu: mouse pad,
hava üfleyici (air duster), klavye bilek desteği, hesap makinesi, çıkartma ve bir bilgisayar seti
listelendi. Kural motoru (0225) cihaz merkezlidir; bilinen türler telefon, tablet, laptop, kulaklık vb.
`keyboard` yalnız tabletin aksesuar SINIFIYDI, bir TÜR değildi. "klavye" sorgusunun baş türü olmadığı için
hiçbir ürün aşağı itilmiyordu (0305 "Sınırlar": kuralın tanımadığı türlerde eleme yoktur).

Etiketli katalogda (`labeled-catalog.json`) aynı desen var: "Mouse Pad … Keyboard Mat",
"Electric Duster … Keyboard Lens Cleaning", "Backlit Keyboard For Acer Nitro 5 … Laptop Keyboards"
(laptop yedek klavyesi). Aday kapısı kelimeyi başlıkta bulduğu için hepsi aday olur.

## Karar

1. **`keyboard` türü** (`klavye`, `keyboard`; kök eşleşme) yerleşik sete eklenir.
2. **Sınıflar** (hepsi `soft_penalty`, yalnız klavye türünde, `weak`): `desk_pad` (mevcut), `decal` (mevcut),
   yeni `keyboard_accessory` (tuş kapağı, bilek/dirsek desteği, klavye kılıfı/koruyucu, temizlik
   fırçası ve hava üfleyici, switch test aleti, stabilizer), yeni `laptop_keyboard` (dizüstü değişim
   klavyesi), yeni `calculator`.
3. **Konum aranmaz.** Cihaz türlerinde sınıf kuralı konumsaldır ("telefon kılıfı" bitişik, ya da cihaz
   sözü hiç yok); çünkü cihaz başlığında aksesuar sözü geçebilir. Klavye türünde bu sınıfların hiçbiri
   klavye olamaz ve tür sözü başlıkta ödünç geçer ("Mouse Pad … Keyboard Mat"), bu yüzden sınıf sözü
   asıl adda (`+` / `with` öncesi) bir yerde geçiyorsa aşağı itilir (`compile.ts`, `no_type` etiketi:
   ürün rolü toplu işine gitmez, toplu iş davranışı değişmez).
4. **Başka cihaz türü varsa klavye baş tür olmaz** (`plan.ts`): "ipad klavye", "laptop klavye", "tablet
   klavye" bugünkü gibi cihaza uyumlu aksesuar sorgusudur.
5. `peripheral` (mouse) klavye türüne BİLEREK bağlı değil: "klavye mouse seti" gerçek klavye ürünüdür.

Mevcut mekanizma gereği aşağı itilen ürün, havuzda yeterli ana ürün varsa (sohbet yedek hattı, #598)
listeden de düşer; yeterli ana ürün yoksa yalnız alta iner (boş sonuç üretilmez).

## Ölçüm

Yerelde (306 ürünlük etiketli katalog + elle yazılmış 14 örnek başlık: 8 klavye, 6 klavye-dışı;
`searchByIntent`, kural kipi açık): "klavye" 18 sonuçtan 9 sonuca indi. Önceden ilk 4 sıra katalogdaki
gerçek 4 klavye-dışı başlıktı (mouse pad ×2, hava üfleyici, laptop yedek klavyesi); şimdi 9 sonucun
hepsi klavye (bilgisayar seti son sırada). Elle yazılan başlıklar üretim verisi DEĞİLDİR; üretimde
doğrulanmadı. "ipad klavye" ve "laptop klavye"
çıktısı değişmedi. Dondurulmuş kalite kapısı (306 ürün) ve kural birim testleri değişmeden geçer.
Canlı katalog benchmark'ı (`bench:search`, üretim, salt okunur) bu PR'da KOŞULMADI.

## Sınırlar

- **Üretimde yayın gerekir.** Yerleşik set yalnız DB'de etkin sürüm yoksa kullanılır (0225 §5). Etkin
  sürüm varsa yönetim panelinde ("Yerleşik seti taslağa al" yalnız eksikleri ekler) yeni tür ve sınıflar
  taslağa alınıp yayınlanmalıdır.
- Başlığında hiçbir sınıf sözü olmayan "keyboard" kirliliği (iletken mürekkep kalemi, buton, çıkartma
  yaprakları) bu kararla düzelmez; gerçek başlıklar üretimde görülmeden sınıf eklenmedi.
- Bilgisayar seti ("Intel i3 … Klavye + Mouse") hâlâ klavye sayılır: "bilgisayar klavyesi" gerçek
  klavye başlığıdır, "bilgisayar" sözüne dokunulmadı.
- Etiketli katalogda gerçek harici klavye yok; kapıya `klavye` regresyon sorgusu eklemek için üretimden
  salt okunur keşifle (`fixtures/discovery-spec.tsv`) pozitif örnek toplamak gerekir. Bu PR'da birim
  testiyle (`rules/keyboard.test.ts`) korunur.
- `mouse` aynı sorunu taşıyabilir ("fare" Türkçede kemirgen de demektir); ayrı ölçüm ister.

## Reddedilen

Konum aramayı bütün türler için kaldırmak (telefon başlığında "case" geçmesi normaldir); klavye türüne
`peripheral` bağlamak (klavye+mouse seti düşerdi); "bilgisayar" sözüyle bilgisayar setini düşürmek
(bilgisayar klavyesi düşerdi); her başlığa "baş isim klavye olmalı" zorunluluğu (müzik klavyesi, "Klavyeli
tablet" gibi başlıklar kırılırdı).

## Ek (17 Aralık 2026): canlı sohbet bulguları

Yayından sonra gerçek sohbette ("klavye → Ofis ve Yazı") ilk 24 üründen yalnız 5'i klavyeydi; arama
tanısı (`/yonetim/arama/tani?q=klavye`) "klavye" için 1132 sonucun hepsinde aynı metin alakası (0,25)
gösterdi. Panel önizlemesi (`/yonetim/sozluk/kurallar`) etkin sürümde baş türü doğru buldu ama 10 gerçek
başlığın hepsini "Ana ürün" saydı. Nedenler: (a) asıl ad `with` / `+` öncesidir ("Playmat … with Zones …
Mousepad" başlığında mouse pad asıl adın dışında kalır); (b) kirlilik daha geniş: Gateron/Kailh switch'ler,
"Klavye Tuş Takımı" (laptop yedek klavyesi), uzatma tablası, iletken kalem, masa ısıtıcı pad.

Eklenen yüzeyler (gerçek başlıklardan, `keyboard_accessory` ve `laptop_keyboard`): switch for / linear /
tactile / magnetic / silent switch, gateron, kailh, desk pad, playmat, extension board, keyboard bracket /
tray, circuit scribe, conductive ink, klavye tuş takımı, yedek tuş. Sınıf yüzeyleri sorguda da aranır
(kullanıcı "door lock" yazınca sınıf isabeti aksesuar kipini açar); bu yüzden `ssd`, `ryzen`, `intel core`,
`gaming laptop` (bilgisayar seti sınıfı) ve tek başına aranan ürünler (kapı kilidi, süpürge, kupa, kalem)
BİLEREK eklenmedi: `laptop 16gb ram` testi bu yüzden bozuldu, geri alındı.

Hâlâ düzelmeyen: başlığında klavye geçen hazır bilgisayar/dizüstü setleri, kapı kilidi, masaj topu, kupa,
süpürge gibi alakasız ilanlar, `+` ile bölünen başlıklar. Kalıcı çözüm sıralama sinyalidir (metin alakası
şu an hepsinde eşit): klavye kategorisi (`elektronik/bilgisayar/klavye-mouse`) ya da başlıkta klavyenin baş isim
olması; ayrı iş.
