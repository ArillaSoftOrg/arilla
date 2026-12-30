# ManiCepte mobil

Expo (Android + iOS). Backend: `apps/web` altındaki `/api/mobile/v1` (karar 0345).
Bu klasör kök pnpm workspace'inde değildir; komutlar burada `npm` ile çalışır.

```bash
npm ci
npm run typecheck
npm test                 # tema belirteçleri web ile aynı mı
EXPO_PUBLIC_API_URL=http://localhost:3000 npx expo run:android   # yerel sunucu + `adb reverse tcp:3000 tcp:3000`
```

Sunucu tarafı ayarları: `MOBILE_API_ENABLED=true`, `APPLE_NATIVE_CLIENT_ID=com.manicepte.app`,
isteğe bağlı `MOBILE_MIN_VERSION`. Uygulamada sunucu anahtarı yoktur.

Yayın: `store/CHECKLIST.md`. iOS doğrulaması: `IOS-TEST.md`.
Ertelenen Trendler bulguları: `../../docs/mobile-trendler-backlog.md`.
