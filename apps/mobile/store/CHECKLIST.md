# Yayın kontrol listesi

## Hesap ve kimlikler (kullanıcıda)
- [ ] `com.manicepte.app` iOS ve Android'de uygun
- [ ] Apple App ID'de "Sign in with Apple"; Services ID anahtarı bu App ID ile grupta
- [ ] App Store Connect kaydı; Play Console kaydı
- [ ] Play hesabı kişisel ve 13 Kasım 2023 sonrasıysa: en az 12 testçiyle 14 gün kesintisiz kapalı test
- [ ] EAS kullanılacaksa Expo hesabı ve `eas init` (proje kimliği)

## Sunucu (ayrı onayla)
- [ ] PR birleştirme ve dağıtım
- [ ] `MOBILE_API_ENABLED=true`, `APPLE_NATIVE_CLIENT_ID=com.manicepte.app`
- [ ] Gizlilik ve KVKK metninin güncel hâli yayında (hukuk onayı)
- [ ] Perplexity / Linkup / SerpApi aktarım sözleşmelerinin durumu yazılı olarak belli
- [ ] Şirket unvanı ve adresi sitede (`packages/core/src/config/legal-identity.ts`)
- [ ] Destek adresi: https://manicepte.com/destek

## Build ve gönderim (ayrı onayla)
- [ ] Android imzalama anahtarı (Play App Signing + yükleme anahtarı): `upload-key.md`
- [ ] `eas build --profile production` ya da yerel imzalı AAB
- [ ] iOS arşivi Xcode 26+ ile
- [ ] Ekran görüntüleri: 6,9" iPhone ve telefon (Play, en az 2), Play özellik görseli 1024×500
- [ ] İçerik derecelendirme anketi; yapay zekâ içeriği beyanı
- [ ] Demo hesap (`review-account.md`) ve inceleme notu
- [ ] Ekran görüntüleri `screenshots.md` planına göre
- [ ] Yaş derecesi anketi: hizmet 13+; yaş doğrulaması yok; yapay zekâ sohbeti ve dış mağaza
      bağlantıları doğru işaretlenir
- [ ] Ürün görselleri ve mağaza verisi için kullanım izinleri dosyalandı
- [ ] iOS: `ios-handover.md`
- [ ] `IOS-TEST.md` tamamlandı

## Politika dayanakları (29 Aralık 2026'da okundu)
- Apple 1.2 (üretken AI: filtre + bildirme), 4.8 (Apple ile giriş), 5.1.1(v) (uygulama içi hesap
  silme), 5.1.2(i) (üçüncü taraf AI için açık izin): developer.apple.com/app-store/review/guidelines
- Xcode 26 / iOS 26 SDK: developer.apple.com/news/upcoming-requirements
- Hesap silme + web adresi: support.google.com/googleplay/android-developer/answer/13327111
- Hedef API 36: support.google.com/googleplay/android-developer/answer/11926878
- Kapalı test: support.google.com/googleplay/android-developer/answer/14151465
