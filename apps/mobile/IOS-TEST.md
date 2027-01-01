# iOS doğrulaması (Mac gerekir)

iOS bu depoda **henüz doğrulanmadı**. Aşağıdaki adımlar Mac'te koşulur; sonuçlar işaretlenmeden
iOS için "çalışıyor" denmez.

## Hazırlık

- Xcode 26 ya da üstü (App Store yükleme şartı), Node 24, CocoaPods.
- Sunucu: mobil API açık bir ortam. Üretim açılmadan önce yerel sunucu kullanılır.

```bash
git switch main && git pull
cd apps/mobile && npm ci
# Simülatör + aynı Mac'teki yerel sunucu:
EXPO_PUBLIC_API_URL=http://localhost:3000 npx expo run:ios
# Üretim API'si ile iPhone:
EXPO_PUBLIC_API_URL=https://manicepte.com npx expo run:ios --device
```

Xcode'da imzalama için Apple Team seçilir; App ID `com.manicepte.app` için "Sign in with Apple"
yetkisi açılır.

## Kontrol listesi

- [ ] Ana ekran: açık ve koyu tema, çentik/ana ekran çubuğu boşlukları
- [ ] Menü açılışı, kenardan kaydırarak geri
- [ ] İlk açılışta tanıtım bir kez çıkıyor; sonraki açılışta ve yeni sohbette çıkmıyor
- [ ] Klavye giriş alanını kapatmıyor (ana ekran ve sohbet)
- [ ] Sesle yazma (iPhone): izin yalnız mikrofona dokununca, Türkçe metin göndermeden düzenlenebiliyor
- [ ] Misafir araması → giriş önerisi kapatılabiliyor
- [ ] E-posta, Google ve yerel Apple girişi; girişten sonra misafir araması sohbete taşınıyor
- [ ] Yapay zekâ izni ilk mesajdan önce soruluyor; "Vazgeç" mesajı göndermiyor
- [ ] Metin araması, takip sorusu, netleştirme seçeneği
- [ ] Kamera (izin metni) ve galeri ile arama
- [ ] Ürün bağlantısı yapıştırarak arama
- [ ] Ürün sayfası → "Mağazaya git" (Safari ya da mağaza uygulaması açılıyor)
- [ ] Web'de açılan sohbet uygulamada, uygulamadaki web'de görünüyor
- [ ] Uçak kipi: hata + "Tekrar dene"
- [ ] Yanıtı bildir
- [ ] Sol panel tam ekran; liste kayarken Ayarlar ve Yeni sohbet sabit; sohbet arama
- [ ] Tema menüsü; Bildirimler, Kişisel Zekâ ve izin anahtarları yeniden açılışta korunuyor
- [ ] Hesabı yönet: ad değişikliği; sorun bildirme
- [ ] Çıkış; hesap silme (Apple ile girilen hesapta Apple doğrulaması istenir)
- [ ] VoiceOver ile ana akış
- [ ] Üretilen `Info.plist`: `UIBackgroundModes` ve Face ID metni yok; izin metinleri Türkçe
- [ ] Giriş ve ilk açılışta yaş cümlesi; ManiPuan 18+ beyanı verilip geri alınabiliyor
- [ ] Üst üste açılan pencereler (izin, ses, ekleme) takılmıyor; Apple girişinden vazgeçmek sessiz,
      gerçek hata mesaj gösteriyor
- [ ] iPad'de açılıyor ve kullanılabiliyor

## TestFlight

```bash
EXPO_PUBLIC_API_URL=https://manicepte.com npx expo prebuild --platform ios --clean
open ios/*.xcworkspace
```

Xcode → hedef "Any iOS Device" → Product → Archive → Distribute App → App Store Connect.
Her yüklemede yapı numarası artar.
