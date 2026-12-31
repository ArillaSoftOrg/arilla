import type { ExpoConfig } from "expo/config";

/**
 * Uygulamada sunucu anahtarı yoktur; tek ortam ayarı API adresidir. `production` profili
 * `eas.json`'da https adresi verir; yerel geliştirmede `adb reverse` ile localhost kullanılır.
 */
const apiUrl = (process.env.EXPO_PUBLIC_API_URL ?? "https://manicepte.com").replace(/\/+$/, "");
const insecure = apiUrl.startsWith("http://");
const BUNDLE_ID = "com.manicepte.app";
const MICROPHONE = "Mesajını sesle yazabilmen için mikrofona erişilir.";

const config: ExpoConfig = {
  name: "ManiCepte",
  slug: "manicepte",
  scheme: "manicepte",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: BUNDLE_ID,
    supportsTablet: false,
    usesAppleSignIn: true,
    infoPlist: { ITSAppUsesNonExemptEncryption: false },
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyAccessedAPITypes: [
        {
          NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryUserDefaults",
          NSPrivacyAccessedAPITypeReasons: ["CA92.1"],
        },
      ],
    },
  },
  android: {
    package: BUNDLE_ID,
    adaptiveIcon: {
      backgroundColor: "#0d0d0d",
      foregroundImage: "./assets/adaptive-foreground.png",
      monochromeImage: "./assets/adaptive-monochrome.png",
    },
    // Kamera ve mikrofon yalnız kullanıldığı anda; galeri sistem seçicisiyle (izin yok).
    permissions: ["CAMERA", "RECORD_AUDIO"],
    blockedPermissions: [
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.READ_MEDIA_IMAGES",
      "android.permission.SYSTEM_ALERT_WINDOW",
    ],
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-font",
    "expo-apple-authentication",
    [
      "expo-image-picker",
      {
        cameraPermission: "Aradığın ürünün fotoğrafını çekebilmen için kameraya erişilir.",
        photosPermission: "Aradığın ürünün fotoğrafını seçebilmen için fotoğraflarına erişilir.",
        // `false` mikrofon iznini tümden engeller; sesle yazma aynı izni kullanır.
        microphonePermission: MICROPHONE,
      },
    ],
    [
      "expo-speech-recognition",
      {
        microphonePermission: MICROPHONE,
        speechRecognitionPermission:
          "Söylediklerin, mesaj alanına yazılması için konuşma tanıma hizmetiyle metne dönüştürülür.",
      },
    ],
    [
      "expo-splash-screen",
      {
        // Logo yerel ekranda değil, JS intro'sunda (src/ui/intro.tsx) belirir: yalnız arka plan rengi.
        backgroundColor: "#fcfcfc",
        dark: { backgroundColor: "#0e0f11" },
      },
    ],
    // Uygulama sesleri için; kayıt gerekmediğinden mikrofon izni eklenmez (konuşma tanıma kendi iznini ister).
    ["expo-audio", { microphonePermission: false }],
    ["expo-build-properties", { android: { usesCleartextTraffic: insecure } }],
  ],
  extra: { apiUrl },
  experiments: { typedRoutes: false },
};

export default config;
