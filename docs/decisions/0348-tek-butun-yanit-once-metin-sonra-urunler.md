# 0344 — Tek ve bütün yanıt: doğrulandıkça akan metin, sonra ürünler

Durum: uygulandı. Yeni bayrak ve migration yok; geri alma `git revert`.
Değiştirdiği kararlar: 0275 ve 0277 (rapor yazımı), 0302 ve 0306 (danışmanın zamanı ve sırası), 0312 (araştırma hamlesi).

## Sorun

"Nike Court Vision gibi bir ayakkabı arıyorum" yazınca ürünler listeleniyor, saniyeler sonra listenin üstüne uzun
bir metin ekleniyordu. Nedenleri:

1. Eklenen metin danışman değerlendirmesiydi: ürünler çizildikten sonra `after()` ile yazılıyor, istemci yoklayıp
   ızgaranın üstüne koyuyordu. `after()` sayfa akışının bitmesini (internet kartları dahil) beklediği için model
   yaklaşık 4 sn sürse de metin çok daha geç geliyordu.
2. Director talimatı "farklı alternatif" isteğini araştırma dışı sayıyordu; benzerlik isteği hiç araştırılmıyordu.
3. Araştırma raporu bütün olarak bekleniyordu: kanıt 11-39. saniyede hazırken ilk metin 22-78. saniyede çıkıyordu.

## Karar

- **Amaç tek ve zorunlu alandır.** Yorumlayıcı çıktısına `goal` eklenir
  (`find | similar | compare | evidence | advice | learn | chat`). `research` ve `evaluate` hamleleri ondan türer;
  sunucu doğrulaması (0312) aynen çalışır. Kelime listesi yoktur. Araştırma planı (örnek ürün, modeller, ölçütler,
  sorgular) aynı çağrıda gelir, ayrı plan çağrısı yapılmaz; eksikse eski plan çağrısına düşülür.
- **Araştırma cevabı bölüm bölüm yayımlanır.** Akışın birimi denetimden geçmiş bölümdür: yazım → kural denetimi →
  hakem → `research_event` `text` olayı. Bölümler paralel yazılır, sırayla yayımlanır, sonradan değişmez.
  Gösterimin tek kaynağı bu olaylardır; süren, biten ve yarıda kalan koşu aynı metni gösterir.
- **Benzerini arama akışı:** örnek ürün tanıtılırken adaylar bulunur; örnek ürün ve sürümleri aday olamaz; katalogda
  karşılığı olan aday öne geçer; kartlar metinde anlatılan modellerdir.
- **Süre:** benzer ve karşılaştırma 30 sn, kanıt araştırması 70 sn kesin sınır. Takılan yazım çağrısı 5 sn sonra bir
  kez daha istenir (18 çağrı tavanı içinde).
- **Danışman cevabın parçasıdır:** yalnız `goal=advice` iken (ya da sonuç yokken genel rehber için) çalışır, 8 sn
  sınırlıdır, ürün kartlarından önce gösterilir. İstemci yoklaması kaldırıldı.
- **Kartlar metinden sonra:** okuma hızı 18 kelime/sn sabittir ve hiçbir koşulda hızlanmaz; ürün kartları metnin
  gösterimi bitince çizilir. Geçmiş sohbet, yenileme ve azaltılmış harekette hemen görünür.
- **Dürüstlük:** hiç bölüm yayımlanamazsa katalog araması "İnternet araştırmasını tamamlayamadım" cümlesiyle
  gösterilir. Metin başladıktan sonra kesilirse yayımlanan bölümler kalır ve eksik olduğu söylenir.

## Reddedilen alternatifler

- Ham token akışı: denetlenmemiş bilgi gösterir.
- Tam raporu bekleyip parça parça oynatmak: gerçek akış değildir, bekleme sürer.
- Araştırmayı isteğe bağlı hamle listesinde tutmak: ölçümde model aynı istekte hamleyi bazen atladı (43/44 ve
  40/48); zorunlu amaç alanıyla iki koşuda 47/48.
- Ürünler hazır olunca kalan metni hızlandırmak: okuma hızı kullanıcının tercihidir.

## Bilinen sınırlar

- Seçim yardımında kartlar danışmanı ve metnin okunmasını bekler; önceki düzene göre daha geç görünür.
- Günlük araştırma harcama tavanı değişmedi; benzerlik istekleri de ondan harcar.
- Gösterilen bir ürünün fiyat nedenini sorma, ölçümde araştırma olarak sınıflandı.

## Ek (30 Aralık 2026): kartlar yavaş model aramasını beklemez

Canlıda kartlar ~45 sn gecikti: eşleştirmesi koşuda yetişmeyen tek model gösterimde yeniden aranıyor, hazır
ürünler onu bekliyordu. Koşu en az bir ürün bulduysa kaydı olmayan model yeniden aranmaz ve hakkında
"katalogda yok" denmez. Hiç ürün yoksa gösterim araması en çok 5 sn sürer.

Aynı gün: model adı ürün türünü söylemez ("Air Jordan 1" adlı yapı seti ayakkabı kartı olmuştu). Katalog
eşleştirmesi turun ürün türünü alır ve aramanın tür denetimini (0351) uygular; tür bilinmiyorsa değişmez.

## Ek (2 Ocak 2027): soru paneli de metni bekler

Netleştirme paneli asistan metni bitmeden açık görünmez: başlık metinden sonra aynı okuma hızında yazılır,
seçenekler başlığı bekler. Geçmiş sohbette, yenilemede ve azaltılmış harekette hemen görünür.
