# 0360 - Trendler: kapak odağı, büyük kart yönlendirmesi, başlık sınırı, oklar, geri dönüş ve CLS

**Durum:** Kabul edildi (ürün sahibi, 30 Aralık 2026; #705 tasarımı korunarak son düzeltmeler).
Yalnız `/trendler` listesi. **İlişkili:** 0358 (nihai tipografi), 0359 (tematik vitrinler; bu işte DEĞİŞMEDİ),
0316 (editoryal tasarım).

## Kararlar

1. **Kapak odağı.** Büyük yatay kartın kapağı (3:2 dosya) kutuya göre dikeyde kırpılır; merkez odak
   kişilerin başını kesiyordu. Odak noktası yönetimde verilmemişse varsayılan `50% 18%` (üst bölüm) olur;
   verilmişse `--cover-focal` önceliklidir. Kapak dosyaları değişmez; yalnız `.featureMedia` kapsamı.
2. **"Koleksiyonu keşfet →"** her sekmenin büyük kartına geri eklendi (dekoratif, `aria-hidden`; bağlantı
   başlıktadır, tıklama alanı kartın tamamıdır). Tematik vitrin bileşeni zaten kendi bayrağıyla gösteriyordu.
3. **Başlık sınırı.** Küçük kartlarda (dergi ızgarası ve "Tüm koleksiyonlar") başlık en çok üç satır
   (`line-clamp: 3`); tam başlık DOM'da ve detay sayfasındadır. Tıklama kaplaması (`::after`) kartın
   konumuna bağlı olduğundan kırpmadan etkilenmez.
4. **Kaydırma okları gerçek taşmaya bağlı.** İki hata giderildi: (a) oklar yalnız telefonda vardı, geniş
   ekranda sekmeler taşsa da yoktu; artık her genişlikte yalnız taşma varken görünür. (b) Taşma, ok yeri
   ayrıldıktan sonra daralan LİSTENİN genişliğine göre ölçülüyordu; sekmeler okla birlikte sığmayıp
   oksuz sığdığında ok sonsuza dek görünürdü (ör. 604-624 px). Ölçüm artık kabın tam genişliğine göre;
   kap, liste ve her sekme `ResizeObserver` ile, yazı tipi yüklenince de yeniden ölçülür. Masaüstünde liste
   kabından negatif kenar boşluğu (odak halkası payı) kadar taşar; bu pay kullanılabilir genişliğe eklenir,
   aksi halde ok durumundan gelen ölçüm 8 px'lik bir bölgede takılı kalırdı.
5. **Geri dönüşte durum.** Seçili sekme zaten adres çapasındadır. "Tüm koleksiyonlar" açık/kapalı durumu
   ve kaydırma konumu tarayıcı geçmiş kaydında (`history.state`, anahtar `trendlerView`) tutulur: kayıt
   sayfaya özeldir, geri dönüşte aynı kayıt gelir, yeni ziyarette yoktur. `localStorage`/`sessionStorage`
   YOKTUR; kayıt yazılamazsa sayfa yine eksiksiz açılır. Konum kaydırma durulunca, bağlantıya tıklarken
   ve sayfa gizlenirken yazılır (Safari `replaceState` hız sınırı için olay başına değil); geri yükleme,
   sekme ve açık bölüm uygulandıktan, yazı tipi yüklendikten sonra yapılır. Next'in kendi geçmiş alanları
   korunur (çapa değişimi artık durumu silmez).
6. **CLS (kök neden).** `/trendler` akış iskeleti (Suspense) kısaydı; 1024/1440 px'te altbilgi ilk ekranda
   kalıyor, içerik gelince aşağı kayıyordu (ölçülen 0,47 / 0,33; kaynak sitenin kendi altbilgisi, üçüncü
   taraf entegrasyonu DEĞİL). İskeletin yüksekliği en az bir ekrandır (`min-height: 100svh`): altbilgi ilk
   ekranın dışında kalır. Üçüncü taraf betiklere dokunulmadı.

## Reddedilen

- **Kapak dosyalarını yeniden kırpmak/üretmek:** mevcut kapaklar değişmeyecek; odak CSS ile verilir.
- **Başlığı JavaScript ile kısaltmak:** CSS `line-clamp` yeterli, DOM'daki tam başlık erişilebilir kalır.
- **Konumu `sessionStorage`'da tutmak:** repo kuralı depolamaya bağımlı akışı yasaklar; geçmiş kaydı
  sayfaya özel ve kendiliğinden temizlenir.
- **CLS için içerik yüksekliğini sabitlemek:** içerik değişkendir; iskeletin ekran yüksekliği yeterli.

## Sınır

Tematik vitrin bileşeninin yerleşimi, veri yapısı ve yönetim paneli değişmedi.
Ortak dosyadaki (`trendler-view.tsx`) değişiklik iki satırdır: büyük karta `cta`, görünüm durumu bileşeni.
