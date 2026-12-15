# 0307 - Görsel izni: satır içi şerit yerine fotoğrafa bağlı balon

**Durum:** Kabul edildi. Yalnızca sunum değişir; rıza mekanizması, metin ve sürüm aynıdır.

## Bağlam

0105'teki satır içi şerit, ana sayfanın tam ekran hero'sunda (#648 ile gelen sade hero) kutunun
üstünde tam genişlikte bir blok olarak açılıyor ve sayfa yerleşimini itiyordu (canlı görsel arama
kabul testi). Ortalı büyük pencere denendi; masaüstünde fotoğrafla bağı kopuk ve ağır bulundu.

## Karar

0105'in 1. maddesindeki **biçim** değişir; içeriği ve kuralları aynıdır.

1. Rıza yoksa seçilen fotoğraf, kutunun sol üstünde 64 × 64 px **yalnız yerel önizleme** olarak
   görünür (bellekte; sunucuya gitmez) ve gönderilemez: Gönder düğmesi pasif görünür, Enter izin
   balonuna odak taşır.
   Kaldırma çarpısı fotoğrafın sağ üst köşesindedir.
2. İzin, o önizlemeye bağlı bir konuşma balonunda sorulur: fotoğrafın üstünde açılır, ok ucu
   fotoğrafı gösterir; en fazla 420 px, 22 px köşe, ince kenarlık, hafif gölge. Arka plan
   karartılmaz; balon sabit konumlu ve gövdeye taşınır, sayfa yerleşimi kaymaz. Başlıkta küçük
   gizlilik ikonu ve altında ince marka (lime) çizgisi yalnızca süstür.
3. Balon yalnızca **tamamı** (metin ve gizlilik bağlantıları, kaydırmasız) fotoğrafın üstüne ve
   üst gezinme çubuğundaki metinlerin altına sığıyorsa kullanılır: balonla yatayda çakışan gezinme
   metinleri (bağlantılar, marka) örtülmez (satır kutusunun alt payına en fazla 2 px). Örn.
   1440 × 900'de balon bağlantı metinlerinin hemen altında açılır; 1280 × 720'de sığmadığı için
   alt panel kullanılır. Telefon genişliğinde (< 640 px) ve çapa yoksa da kompakt alt panel
   (içerik kendi içinde kayar, başlık satırında küçük önizleme; geniş ekranda ≤ 560 px).
4. İçerik 0105 ile **birebir aynı**: başlık, özet, geri çekme cümlesi, "Gizlilik tercihleri" ve
   "KVKK Aydınlatma Metni" bağlantıları. Özet, karakteri değişmeden cümle gruplarına bölünerek
   gösterilir; yeni metin eklenmez.
5. Kabul ve ret **eşit görsel ağırlıkta** kalır (0101 madde 3, `docs/kvkk.md`): aynı boyut, aynı
   belirgin çerçeve; hiçbiri önceden seçili değil, açılışta odak başlığa gider.
6. Esc, "Vazgeç" ve fotoğraftaki çarpı = ret (kayıt yazılmaz, fotoğraf ve balon kalkar). Kayıt
   yazılırken kapatılamaz. Kapanınca odak önceki öğeye döner. Kabulde balon kapanır, fotoğraf
   kutuda kalır (gönderilebilir).
7. `CHAT_IMAGE_CONSENT_VERSION` değişmez (`chat-image-2026-10-12`): metin değişmediği için daha
   önce verilmiş geçerli rızalar geçerli kalır, yeniden sorulmaz.

Ana sayfa kutusu ve sohbet kutusu aynı bileşeni kullanır.

## Değişmeyenler

0101 ve 0105'in geri kalanı: dosyanın rızaya kadar yalnızca bellekte beklemesi (onaydan önce hiçbir
şey gönderilmez), sunucu kapısı (`hasChatImageConsent`, `consent_required`),
`setChatImageConsentAction`, `user_consent` kaydı, geri çekme, Gemini çağrısı, 90 gün saklama.

## Açık konular (bu kararın kapsamı dışında, ürün + hukuk kararı gerekir)

- **Kısaltılmış açıklama önerisi** (yalnız ilk iki cümlenin ilk kısmı): yurt dışı aktarım cümlesini,
  90 gün saklama ve hassas veri uyarısını çıkarır. 0105 "şerit 0101'deki bilgilendirme içeriğinin
  (aktarım, saklama, hassas veri uyarısı, geri çekme) hepsini taşır" der; ayrıca 0101 madde 4'e
  göre metin değişince sürüm artar ve mevcut rızalar yeniden sorulur. Uygulanmadı.
- **Kabul düğmesini lime vurgulamak**: 0101 madde 3 ve `docs/kvkk.md`'deki eşit ağırlık ilkesini
  değiştirir. Uygulanmadı.

## Reddedilen alternatifler

- Ortalı modal (`showModal`, karartma): fotoğrafla bağı yok, masaüstünde ağır.
- Şeridi koruyup yalnız genişliğini sınırlamak: hero'yu yine iter, küçük ekranda içerik sığmaz.
