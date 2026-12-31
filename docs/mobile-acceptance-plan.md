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

### Sınır

En fazla 9 gönderim (aşağıdaki 1. ve 2. adım). Tur başına en fazla 2 sohbet çağrısı; araştırma açılırsa o turda en fazla 18
çağrı daha (`CLAUDE.md` kural 1). En kötü üst sınır 180 çağrıdır, beklenen çok daha azdır. Saatlik
tavana gelinirse beklenir; sınır gevşetilmez. Ürün sahibinin açık onayı olmadan başlanmaz.

1. Aynı sohbette: `iphone` → `iPhone 15 serisi` → `bilgisayar` → `Oyun` → `bilgisayar` → `telefon`.
2. Yeni sohbetlerde: bir giyim metin araması, bir fotoğraflı arama, bir ürün linki.
3. Her turda klavye açıkken ve yanıt akarken: son mesaj ve kartlar yazma alanının altında kalmıyor mu;
   uzun yanıtta kaydırma konumu korunuyor mu.
4. Aynı sohbeti web'de aç: mesajlar ve ürünler aynı mı.

Rapor: her tur için mesaj, yanıt, netleştirme soruları, listelenen ürünler ve mağaza dağılımı, ekran
görüntüsü.

## Android

Bu Mac'te Android SDK ve emülatör yok; başlık, klavye ve `multiply` davranışı Android'de
doğrulanmadı. Yayından önce en az bir gerçek Android cihazda A1–A9 koşulur.
