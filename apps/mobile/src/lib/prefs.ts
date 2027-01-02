import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";

export type ThemeChoice = "system" | "light" | "dark";

export const prefs = {
  token: () => SecureStore.getItemAsync("session"),
  setToken: (value: string | null) =>
    value
      ? SecureStore.setItemAsync("session", value, {
          keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        })
      : SecureStore.deleteItemAsync("session"),
  theme: async (): Promise<ThemeChoice> => {
    const value = await SecureStore.getItemAsync("theme");
    return value === "light" || value === "dark" ? value : "system";
  },
  setTheme: (value: ThemeChoice) => SecureStore.setItemAsync("theme", value),
  /** Uygulama sesleri (varsayılan açık). Yalnız açıkça kapatılmışsa false. */
  sounds: async () => (await SecureStore.getItemAsync("sounds")) !== "off",
  setSounds: (on: boolean) =>
    on ? SecureStore.deleteItemAsync("sounds") : SecureStore.setItemAsync("sounds", "off"),
  /** Titreşim (varsayılan açık); ses tercihinden bağımsız. */
  haptics: async () => (await SecureStore.getItemAsync("haptics")) !== "off",
  setHaptics: (on: boolean) =>
    on ? SecureStore.deleteItemAsync("haptics") : SecureStore.setItemAsync("haptics", "off"),
  welcomed: async () => (await SecureStore.getItemAsync("welcomed")) === "1",
  setWelcomed: () => SecureStore.setItemAsync("welcomed", "1"),
  /** Tanıtımın (onboarding) sonucu: "done" tamamlandı, "skipped" atlandı; yoksa henüz görülmedi. */
  onboarded: async () => {
    const value = await SecureStore.getItemAsync("onboarded");
    return value === "done" || value === "skipped" ? value : null;
  },
  setOnboarded: (value: "done" | "skipped") => SecureStore.setItemAsync("onboarded", value),
  clearOnboarded: () => SecureStore.deleteItemAsync("onboarded"),
  /** Sesin cihaz hizmetine gidebileceği bilgisi bir kez gösterilir. */
  voiceNotice: async () => (await SecureStore.getItemAsync("voiceNotice")) === "1",
  setVoiceNotice: () => SecureStore.setItemAsync("voiceNotice", "1"),
  /** Girişsiz aramada ve mağaza çıkışında kullanılan kalıcı rastgele kimlik (kişisel veri değil). */
  sessionId: async () => {
    const saved = await SecureStore.getItemAsync("sessionId");
    if (saved) return saved;
    const created = Crypto.randomUUID();
    await SecureStore.setItemAsync("sessionId", created);
    return created;
  },
};
