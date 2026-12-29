# 0345 — Mobil uygulama (Expo, Android + iOS)

## Karar

- `apps/mobile`: React Native + Expo + Expo Router. WebView yok. Kök pnpm workspace'inden
  hariçtir, kendi lockfile'ı vardır; web'in bağımlılıkları, Docker imajı ve CI'ı değişmez.
- Mobil, aynı backend'i `apps/web/app/api/mobile/v1` üzerinden kullanır. İkinci arama motoru ya da
  yapay zekâ yoktur; rotalar mevcut `packages/core` işlevlerini çağırır. Bayrak
  `MOBILE_API_ENABLED` (varsayılan kapalı, kapalıyken 404). Migration yok.
- Kimlik yalnız `Authorization: Bearer`, mevcut `session` tablosu. Token cihazda yalnız güvenli
  depodadır.
- Giriş: sistem tarayıcısında web'in mevcut akışı → onay düğmeli `/mobil/giris` → `manicepte://auth`
  ile tek kullanımlık, 60 sn ömürlü, PKCE'ye bağlı kod. iOS'ta ayrıca yerel "Apple ile giriş"
  (`APPLE_NATIVE_CLIENT_ID`); hesap silinirken Apple izni iptal edilir.
- İstek yolunda yeni model çağrısı yok; danışman değerlendirmesi mobilde çalıştırılmaz (yanıt
  metni + kartlar, sonradan ayrı metin yok). Kota, tavan, bayrak ve `*_USERS` kapıları aynıdır.
- Mağazaya çıkış yalnız `POST exits`: tıklama kaydı yazılmadan adres dönmez (kural 8), kanal `api`.
  Uygulama kendi `User-Agent`'ını gönderir (varsayılan okhttp bot sayılır).
- Mobilde üçüncü taraf analitik/reklam SDK'sı yoktur. İlk model çağrısından önce cihazda açık onay.
- Ortak tipler `packages/core/src/mobile/contract.ts` (yalnız tip); renkler
  `packages/ui/src/tokens.css`'ten üretilir; IBM Plex Sans uygulamaya gömülür.

## Gerekçe

Web sohbeti sunucu eylemleri ve sunucu bileşenleriyle çalışıyor; mobilin çağırabileceği bir API
yoktu. İnce bir JSON katmanı iş kurallarını tek yerde bırakır. Sistem tarayıcısı yeni OAuth
istemcisi gerektirmez.

## Reddedilen alternatifler

- WebView sarmalayıcı: mağaza politikası ve istenen deneyim.
- Workspace'e dahil etmek: React Native bağımlılıkları web kurulumunu ve imajı etkiler.
- Özel şemaya doğrudan `303`: CSP `form-action` engeller ve onaysız oturum aktarımına açar.
- Ayrı mobil oturum tablosu: aynı tablo yeterli.

## Kapsam dışı (V1)

Google grounding sonuçları, danışman bloğu, push fiyat alarmı, telefonla giriş, analitik.
