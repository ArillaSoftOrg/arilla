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

### Onay bekleyen küçük tur (en fazla 2 gönderim)

Ürün sahibi 9 gönderimlik planı onaylamadı (1 Ocak 2027). Aşağıdaki tur da ayrıca onay olmadan koşulmaz.

| Gönderim | Mesaj | Beklenen çağrı |
|---|---|---|
| 1 | Yeni sohbette `bilgisayar` | 1 (niyet; netleştirme sorusu beklenir) |
| 2 | Yalnız soru geldiyse seçeneklerden `Oyun` | 1 ya da 2 (niyet, danışman) |

- Beklenen toplam: 2–3 çağrı, 0,05 USD altı.
- Üst sınır: gönderim başına 2 sohbet çağrısı; model araştırma başlatırsa en fazla 18 çağrı daha. İki
  gönderimde en kötü 40 çağrı ve yaklaşık 0,65 USD (sohbet ≈ 0,02 USD/gönderim, çağrı başına en çok
  20 bin girdi belirteci varsayımıyla; araştırma koşusu için kodun ayırdığı tavan 0,30 USD).
- Durdurma: araştırma adımları görünürse hemen "Durdur" ve test biter. Soru yerine ürün gelirse 2.
  gönderim yapılmaz. Hata alınırsa yeniden denenmez.
- İstemci araştırmayı önceden kapatamaz; üst sınır bu yüzden araştırmayı içerir.
- Ön koşul: "Mesajların işlenmesi" izni kapalı; ilk gönderimde çıkan izni ürün sahibi verir.
- Rapor: `CLAUDE.md` "AI sohbet kabul testi" maddeleri. Çağrı sayısı yönetim panelindeki `api_usage`
  kaydından ürün sahibince doğrulanır.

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
