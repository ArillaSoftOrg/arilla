# 0305 — Baskın niyet (ikincil alt tür), ekran birimi ve zaman aşımında ikinci deneme

Tarih: 2026-12-14

## Sorun (506 sorguluk ölçüm ve salt okunur teşhis)

- "telefon" sonuçlarında tuşlu telefonlar akıllı telefonlarla aynı sırada; doğru tür ≠ niyet.
- "55 inç televizyon" sıfır sonuç: başlıklar boyutu `55''` / `140 Ekran` yazıyor, `inç` yazanların
  bir kısmı askı aparatı.
- Dört sorgu 45 sn zaman aşımında: (a) dil karışımlı eş anlamlı dalı (`orta` + `table`) indekste
  milyonlarca satıra yayılıyor (`orta` trigramları "portable" içinde); (b) aksesuarın çok olduğu
  terimde tavansız "aksesuar değil" dalı ağır kural desenini bütün eşleşmelerde çalıştırıyor.

## Karar

1. **İkincil alt tür** (`CHAT_SUBTYPE_INTENT`, varsayılan kapalı): mevcut tek sohbet çağrısı
   `secondaryTerms` verir (kategori başına liste yok). Sunucu kullanıcının sorgusu, markası ve
   nitelikleriyle örtüşen terimi atar. Terim ürün **elemez**; sıralamada alta alır (`intent_rank`).
2. Sayıdan sonraki `inç` / `inch` zorunlu kelime değildir.
3. Arama süresi ikiye bölünür: ilk deneme (36 sn) zaman aşımına düşerse eş anlamlısız ve ana ürün
   dalı en çok 10.000 satır inceleyen ikinci deneme (9 sn). Zamanında biten sorgu değişmez. İlk pay
   30 sn iken "alet çantası seti" (34 sn) yedeğe düşüp alakasız sonuç verdi (506 sorguluk ölçüm).

Gerçek modelle ayar (14 Aralık): ilk talimatta "telefon" boş liste, "fotoğraf makinesi" yaygın
türlerin tamamını döndürdü; talimat "azınlık çeşit, yaygın çeşidi yazma, eski nesil sürüm ilk
sırada" biçiminde yeniden yazıldı. Canlıda görüldü: çok soruluk akışta son aramayı sunucu kuruyor ve modelin niyeti
kullanılmıyor. Bu yüzden alan niyetin içinde değil, model çıktısının kökünde; soru turunda da
yedeğe düşülen turda da korunur.

4. **Eş anlamlı bulanık eşleşmez** (bayraksız). Gerçek sohbette "laptop soğutucu → oyun" listesi
   mouse pad ve sırt çantasıyla doldu: sözlükten eklenen `cooler`, başlıktaki `cool` ile 0,50
   benzerlikle (eşik) geçiyordu. Sözlük alternatifi kabul için kelime başında geçmeli; yazım
   toleransı kullanıcının kendi kelimesinde kalır, sıralama puanı değişmez.

5. **Tamlamanın baş ismi korunur** (bayraksız). "laptop soğutucu" sorgusunda bilinen tür (laptop)
   sona taşınıyor, "soğutucu" atlanabilir hale geliyordu; liste dizüstü bilgisayarla doluyordu.
   Türden sonra gelen kelime kural setindeki aksesuar/parça adıysa ya da sözlükteki bir ismin iyelik
   ekli haliyse ("laptop fanı") sıra korunur.

6. Aynı birim ve baş isim kuralları sohbetin yedek kademeli arama yolunda da uygulanır. O yol
   "55 inç"i `55inc` diye birleştirip sıfır sonuç veriyordu (2. maddenin ilk düzeltmesi yetmemişti).

## Sınırlar

- `/?q=` yolunda model yok: ikincil alt tür yalnız sohbette.
- Sözlükteki şüpheli eş anlamlılar (`scooter` = kaykay, paten) ve `orta ∧ table` birleşiminin ilk
  denemede kaybettirdiği 30 sn açık; aday üretiminde dil ayrımı ayrı iştir.
- Kural paketinin tanımadığı türlerde (matkap, askı aparatı) aksesuar elemesi yoktur.

## Reddedilen

Kategori başına "modern / eski ürün" listesi; ikincil türleri katalogdan dışlamak; ikinci bir model
çağrısı; "yeterli ana ürün" koşullu yeni eleme bayrağı (506 sorguda hiç kart elemedi).

7. Nitelikli baş isim havuzu. "55 inç televizyon" üretimde gerçek televizyonları getirmiyordu: iki slotu da
sağlayan ~1,8 bin ürün vardı, sıkı dal ise sıralamasız 1000 aday alıyordu (yedi gerçek 55 inç televizyon dışarıda
kaldı; yerel CI kataloğu küçük olduğu için pencere hiç dolmuyordu). Taze baş isim havuzu (kalite sıralı) niteleyici
slotlarla süzülüp EK aday olur; sıkı dal aynen kalır, havuz yok/bayatsa davranış değişmez. `SEARCH_HEAD_POOL=on` gerekir.

8. Ekran ölçüsü model hattı değildir. Sohbet yedek hattı sayı içeren her sorguda ("55") model doğrulamasına girer ve
sağlayıcı sırasını kendi skor kovalarıyla yeniden dizer; sürüm eki cezası ("Ultra Hd") gerçek televizyonları 0,94'e
düşürüp aynı ölçüdeki parçaların (1,00) altına itiyordu (üretimde ölçüldü: SQL sırası 1. ve 6., sohbet çıktısı 86. ve 90.).
Ekran birimiyle yazılan sayı artık `size` belirteci; ceza yalnız sorguda model hattı varsa uygulanır ("iphone 17").
Kapı tabanı: `fan-laptop` üst 10'unda bir dizüstü yerine bir laptop soğutucu girdi (etiketi insan doğrulamasına bağlı).
