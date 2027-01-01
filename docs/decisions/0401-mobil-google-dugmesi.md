# 0401 - Mobil Google giriş düğmesi

**Karar:** Mobil "Google ile devam et" düğmesi kendi bileşenidir (`apps/mobile/src/ui/google-button.tsx`,
iOS ve Android ortak). Google marka kurallarındaki renkli G, dolgu, kenar ve metin renkleri
kullanılır. G, resmi `signin-assets` paketindeki PNG'den yalnız 20×20 logo alanı kırpılarak alınır;
rengi ve boyutu değiştirilmez.

- Marka renkleri tema belirteci değildir; yalnız bu dosyada sabittir (web'deki G SVG'si gibi).
- OAuth akışı, PKCE ve yönlendirme değişmez.
- Sapma: Google özel düğmede Google Sans Medium ister; uygulamanın yazı tipi IBM Plex Sans
  kalır (karar 0009, ikinci yazı tipi eklenmez).

**Reddedilen:** Ortak `Button`'a ikon alanı eklemek (marka dolgusu tema rollerine uymaz);
hazır metinli PNG düğme (Türkçe metin yok); `react-native-svg` eklemek (yeni yerel bağımlılık).
