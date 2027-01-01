# Mobil kabul testi planı: gerçek cihaz ve gerçek sohbet

Simülatör bunları doğrulayamaz. Her tur ayrı onayla koşulur: cihaza yükleme ve gerçek model çağrısı
kendiliğinden yapılmaz.

## Ön koşullar

- Onay: fiziksel iPhone'a geliştirme derlemesi ve gerçek Gemini çağrısı.
- Cihaz: Dynamic Island'lı bir iPhone; varsa küçük ekranlı ikinci bir iPhone.
- Hesap: test hesabı (kişisel hesap değil). Hız sınırları gevşetilmez.
- Sunucu: üretim API'si. Uygulama sürümü ve commit rapora yazılır.

## A. Gerçek cihaz (model çağrısı yok)

| # | Adım | Beklenen |
|---|---|---|
| A1 | Trend, ürün, kütüphane, giriş, ayarlar ve tüm alt ekranları aç | İçerik başlığın altından başlar; saat ve Dynamic Island ile çakışma yok |
| A2 | Her ekranda en alta kaydır | Son öğe ana ekran çubuğunun üstünde kalır |
| A3 | Kenardan geri kaydır; yarıda bırak | Başlık ve içerik zıplamaz |
| A4 | Ana sayfa, sohbet, "Sorun bildir", "Hesabı yönet": klavyeyi aç ve kapat | Yazılan alan görünür; kapanınca boşluk kalmaz |
| A5 | Emoji ve dikte klavyesine geç; üçüncü taraf klavye dene | Yazma alanı yeni yüksekliğe uyar |
| A6 | Uçak modunda ürün ve Trendler aç, sonra "Tekrar dene" | Hata başlığın altında; bağlantı dönünce yüklenir |
| A7 | Listelerde çekerek yenile | Gösterge döner ve kapanır; üstte boşluk kalmaz |
| A8 | Açık, koyu, sistem teması arasında geç | Ürün fotoğrafları mat zeminde; koyu temada beyaz kutu yok |
| A9 | Büyük yazı boyutu (Erişilebilirlik) | Başlık, kart ve yazma alanı taşmaz |
| A10 | VoiceOver ile kütüphane kartı ve "Kaldır" | Kart ve eylem ayrı, sırayla okunur |
| A11 | Kamera, galeri, mikrofon izinleri (ver ve reddet) | İstem çıkar; redde uygulama takılmaz |
| A12 | Apple, Google, e-posta ile giriş | Giriş ekranı kapanır, oturum açılır |

## B. Gerçek sohbet (Gemini çağrısı yapar)

`CLAUDE.md` "AI sohbet kabul testi" standardı geçerlidir: mesaj sohbet kutusuna yazılır ve gönder
düğmesine basılır; misafir araması test sayılmaz.

### Test hesabı

- Kişisel hesap kullanılmaz. Ürün sahibi yalnız bu iş için ayrı bir e-posta adresiyle hesap açar;
  şifre ya da bağlantı kimseyle paylaşılmaz, telefonda ürün sahibi girer.
- Hesapta gerçek ad, adres ve kişisel fotoğraf kullanılmaz. Fotoğraf turunda yalnız ürün görünür.
- Test bitince sohbetler Ayarlar > Sohbet geçmişi'nden silinir; hesap silme akışı en son denenir.

### Küçük tur (en fazla 2 gönderim, simülatör)

9 gönderimlik plan onaylanmadı. Bu tur iPhone simülatöründe, yönetici olmayan ayrı bir test
hesabıyla koşulur; hesabı ürün sahibi açar ve girişi kendisi yapar.

1. Tek, basit bir ürün araması: yeni sohbette `siyah kadın sırt çantası`.
2. İkinci gönderim yalnız gerekliyse (netleştirme sorusu gelirse bir seçenek).

Kurallar:

- Elle tekrar ve toplu test yok. Hata alınırsa test biter.
- Araştırma başlarsa hemen durdurulur ve test biter; böylece en fazla bir araştırma koşusu başlayabilir.
- Üst sınır: 0,65 USD. Sohbet tarafı gönderim başına en fazla 2 mantıksal çağrı (≈ 0,02 USD; sağlayıcı
  istemcisi zaman aşımında bir kez kendisi yeniden dener ve her deneme `api_usage`'a yazılır).
  Araştırma için kodun ayırdığı 0,30 USD bir tahmindir, sert tavan değildir; sert tavan günlük
  5 USD'dir. Sınırı koruyan şey durdurma kuralıdır.
- Uygulama 4 sn içinde yanıt görmezse turu kendisi bir kez tetikler (`chats/{id}/run`); kira aynı turda
  ikinci model çağrısını engeller.
- Kayıt: çağrı sayısı ve maliyet (`api_usage`), yanıt süresi (gönderimden cevaba), ürün sonuçları ve
  `CLAUDE.md` "AI sohbet kabul testi" maddeleri.

### Elle yapılacak cihaz adımları

Başka uygulama, sistem sayfası ya da kişisel içerik açtıkları için uzaktan sürülmez: Apple, Google ve
e-posta ile giriş ve kayıt; galeriden görsel ekleme; kamera ve mikrofon izni (ver, reddet); sesle
yazma; "Mağazaya git"; uçak modunda hata ve yeniden deneme; kenardan geri kaydırma; sistem temasını ve
yazı boyutunu değiştirme; VoiceOver.

### Tam kabul turu (ertelendi)

Küçük tur sonrasında ve ayrıca onayla: `CLAUDE.md`'deki geçiş senaryosu, fotoğraf ve link aramaları,
klavye açıkken akış, aynı sohbetin web'de görünmesi.

## Android

Bu Mac'te Android SDK ve emülatör yok; başlık, klavye ve `multiply` davranışı Android'de
doğrulanmadı. Yayından önce en az bir gerçek Android cihazda A1–A9 koşulur.

## Girişli akışlar ve karar 0403 senaryoları

Ortam: yerel sunucu + tek kullanımlık veritabanı (`adb reverse`) ya da demo hesap. Gerçek kullanıcı
silinmez. Her satır sonuç, cihaz, sürüm ve commit ile kaydedilir; emülatör gerçek cihazın yerine
geçmez.

| Senaryo | Kabul ölçütü |
| --- | --- |
| Gerçek AI sohbeti | CLAUDE.md standardı: geçiş senaryosu, ürünlerin tamamı, ekran görüntüsü |
| Yapay zekâ izni | İlk mesajdan önce sorulur; vazgeçince gönderilmez; başka hesaba geçmez |
| Fotoğraf (kamera, galeri) | İzin reddi ve kabulü; sonuç |
| Ürün bağlantısı | Desteklenen, desteklenmeyen, bozuk adres |
| Ses | İzin reddi ve kabulü; metin gönderilmeden düzenlenir |
| Hesap silme (uygulama ve web) | Test hesabının kayıtları, beyanı ve izinleri kalmaz |
| İçerik bildirme | Kayıt görülen yanıtı içerir ve yönetim panelinde görünür |
| ManiPuan 18+ | Beyansız puan ve ödül yok; beyan geri alınabilir |
| Dış bağlantı | `manicepte://chat/guest?q=` sohbet başlatmaz; `manicepte://auth` çalışır |
| Cihaz koşulları | Çevrimdışı, yavaş ağ, koyu tema, büyük yazı, TalkBack, tablet |
