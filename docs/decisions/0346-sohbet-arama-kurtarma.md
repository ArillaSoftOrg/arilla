# 0346 — Sohbette tamamlanmayan arama: kalıcı neden, farklı strateji, tekrarlanmayan ücret

**Tarih:** 29 Aralık 2026 · **Durum:** kabul edildi · Migration yok

## Sorun

"Arama uzun sürdü" uyarılarının çoğu zaman aşımı değildi. Tam arama 0 ürünle bitiyor, isteğe bağlı bir
yedek adım kesiliyor ve boş + kesik sonuç zaman aşımı sayılıyordu. "Tekrar dene" aynı aramayı aynı
bütçeyle koşuyordu. Her sayfa yüklemesi başarısız aramayı ve ücretli internet aramasını yeniden başlatıyordu.

## Karar

1. Nedenler ayrılır: `incomplete` (tarama kesildi), `search_timeout`, `service_error`, `still_running`.
   Kesik tarama kesin "eşleşme yok" sayılmaz (karar 0206 korunur). Neden, deneme sayısı ve denenen
   stratejiler `chat_turn_result.versions` içindedir; metin yazılmaz.
2. Başarısızlık kalıcıdır. Yenileme, başka sekme ve eski blok yeniden aramaz; yalnız "Tekrar dene"
   isteği arar. İstek ve talep satır kilidi altındadır: çift tıklama tek arama üretir.
3. Görünüm başına en fazla 3 arama. `incomplete` → sabırlı, sonra dar; `search_timeout` → dar;
   `service_error` → aynısı bir kez daha. Strateji kalmayınca düğme gizlenir. Model yeniden çağrılmaz.
4. Açık nitelikler (renk, form, malzeme, ölçü) gevşetilmez. Tam eşleşme yokken nitelik sorgudan
   çıkarılıp ürün adıyla aranır, sonra her üründe başlık, katalog rengi ya da normalize özellikle
   kanıtlanır. Kanıtlanmayan ürün gösterilmez; mağaza açıklaması kanıt değildir.
   Aynı kanıt "tam eşleşme" sonuçlarında da istenir: metin kapısı 3+ kelimede bir niteleyicinin eksik
   olmasına izin verdiği için "siyah Nike koşu ayakkabısı" beyaz Nike ve markasız siyah ayakkabı da
   getiriyordu. Kullanıcının adını yazdığı marka da kanıtlanır. Kullanım amacı ("oyun") ve modelin
   sorguda olmayan çıkarımı kriter değildir. Renkler iki dilde ortak listeden, malzemeler sözlüğün
   `synonym` satırlarından eşlenir; "lacivert" isteyene "mavi" gösterilmez.
5. Ücretli internet araması yalnız ilk aramada başlar. Katalog başarısızsa sonucu yine gösterilir;
   yalnız açık sayfanın belleğinde kalır (0102). Yenilemede yeniden aranmaz ve nedeni söylenir.
6. `candidate_scope: "bounded"` sağlayıcıya ulaşır (önceden yolda düşüyordu).

## Geri alma

`CHAT_SEARCH_RECOVERY=off` nitelik kurtarma aramasını ve süzgecini kapatır; kalıcı başarısızlık ve
ücretli tekrar koruması kalır.

## Sınırlar

Nitelik kanıtı katalog verisi kadardır: başlığında ve özelliklerinde yazmayan nitelik "yok" sayılır.
Tekrar denemede internet araması yapılmaz; sonuç ilk istekte yarıda kaldıysa yeni mesaj gerekir.

## Reddedilen alternatifler

Süreyi uzatmak: süre dolmuyordu. Niteliği gevşetip not düşmek: kullanıcı kriteri kaybolur. İnternet
sonucunu saklamak: karar 0102 ve sağlayıcı şartları. Baş isim süzgecini niteliksiz sorgulara da
uygulamak: kalite kapısı yabancı dildeki doğru ürünleri kaybettiğini gösterdi.
