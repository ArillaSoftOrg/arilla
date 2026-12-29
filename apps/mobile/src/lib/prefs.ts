import * as SecureStore from "expo-secure-store";

export type ThemeChoice = "system" | "light" | "dark";

/** Onay metni değişirse sürüm artar ve yeniden sorulur. */
export const AI_CONSENT_VERSION = "1";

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
  aiConsent: async () => (await SecureStore.getItemAsync("aiConsent")) === AI_CONSENT_VERSION,
  setAiConsent: (granted: boolean) =>
    granted
      ? SecureStore.setItemAsync("aiConsent", AI_CONSENT_VERSION)
      : SecureStore.deleteItemAsync("aiConsent"),
};
