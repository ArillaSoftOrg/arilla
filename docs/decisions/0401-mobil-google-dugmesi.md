# 0401 - Mobil Google giriş düğmesi

**Karar:** Mobil "Google ile devam et" düğmesi kendi bileşenidir (`apps/mobile/src/ui/google-button.tsx`,
iOS ve Android ortak). Google marka kurallarındaki renkli G, dolgu, kenar ve metin renkleri
ve yazı tipi (Google Sans Medium) kullanılır. G, resmi `signin-assets` paketinin 4x PNG'sinden logo
alanı kırpılarak alınır; rengi ve oranı değiştirilmez.

- Ölçüler kılavuzun 40 pt düğmesinden 48 pt'ye (Apple düğmesinin yüksekliği) oran korunarak 1,2 kat
  büyütülür: G 24, yazı 16,8/24, boşluklar iOS 19/14, Android 14/12. Köşe 14 pt, Apple ile aynıdır
  (kılavuz özel düğme için köşe değeri vermez).
- Büyük yazı boyutunda metin diğer düğmeler gibi büyür, G sabit kalır.

- Marka renkleri tema belirteci değildir; yalnız bu dosyada sabittir (web'deki G SVG'si gibi).
- OAuth akışı, PKCE ve yönlendirme değişmez.
- Google Sans Medium yalnız bu düğmededir (OFL 1.1, `@expo-google-fonts/google-sans`, pakete
  gömülü; çalışma anında Google'dan çekilmez). Uygulamanın yazı tipi IBM Plex Sans kalır
  (karar 0009).

**Reddedilen:** Ortak `Button`'a ikon alanı eklemek (marka dolgusu tema rollerine uymaz);
hazır metinli PNG düğme (Türkçe metin yok); `react-native-svg` eklemek (yeni yerel bağımlılık).
