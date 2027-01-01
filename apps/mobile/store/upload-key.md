# Android yükleme anahtarı

Anahtar ve parolaları siz üretir ve saklarsınız. Repoya, `.env` dosyasına ve sohbete girmez.

## Üretim (bir kez, repo dışında bir klasörde)

```bash
keytool -genkeypair -v -storetype PKCS12 -keystore manicepte-upload.keystore \
  -alias manicepte-upload -keyalg RSA -keysize 2048 -validity 10000
```

Dosyayı ve parolayı iki ayrı güvenli yerde yedekle (ör. parola yöneticisi + çevrimdışı kopya).
Play Console'da **Play App Signing** açık bırakılır: dağıtım anahtarını Google tutar, bu dosya
yalnız yükleme içindir ve kaybolursa Play desteğinden sıfırlanabilir.

## İmzalı AAB (ücretli EAS gerekmez)

Repoda imzalama ayarı yoktur; Android Gradle eklentisinin komut satırı özellikleri kullanılır.
Parolalar ortam değişkeninden okunur:

```bash
cd apps/mobile
EXPO_PUBLIC_API_URL=https://manicepte.com npx expo prebuild --platform android --clean
cd android
./gradlew bundleRelease \
  -Pandroid.injected.signing.store.file="$MANICEPTE_KEYSTORE" \
  -Pandroid.injected.signing.store.password="$MANICEPTE_STORE_PASSWORD" \
  -Pandroid.injected.signing.key.alias=manicepte-upload \
  -Pandroid.injected.signing.key.password="$MANICEPTE_KEY_PASSWORD"
```

Çıktı: `android/app/build/outputs/bundle/release/app-release.aab`. Yüklemeden önce
`keytool -printcert -jarfile app-release.aab` ile imzanın `manicepte-upload` olduğunu doğrula
(varsayılan debug imzalı paket Play'e yüklenmez). Her yeni yüklemede `versionCode` artmalıdır.
