import type { MobileConfig, MobileMe } from "@contract";
import * as AppleAuthentication from "expo-apple-authentication";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import { Image } from "expo-image";
import * as WebBrowser from "expo-web-browser";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { Platform } from "react-native";
import { API_ROOT, api, setApiToken, setSessionId, setUnauthorizedHandler } from "./api";
import { prefs } from "./prefs";

interface Auth {
  ready: boolean;
  signedIn: boolean;
  me: MobileMe | null;
  config: MobileConfig | null;
  updateRequired: boolean;
  /** `false`: sunucuya ulaşılamadı. */
  refresh: () => Promise<boolean>;
  signInWithBrowser: (provider: "google" | "apple" | "email") => Promise<boolean>;
  signInWithApple: () => Promise<boolean>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
}

const Context = createContext<Auth | null>(null);

/** Çıkışta ve hesap silmede hesaba ait görseller cihazda kalmasın; temizlenemezse akış sürer. */
const clearImageCache = () =>
  Promise.all([Image.clearMemoryCache(), Image.clearDiskCache()]).catch(() => {});

export function useAuth(): Auth {
  const value = useContext(Context);
  if (!value) throw new Error("AuthProvider yok");
  return value;
}

const BASE64URL = (value: string) =>
  value.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const randomHex = () =>
  Array.from(Crypto.getRandomBytes(32), (b) => b.toString(16).padStart(2, "0")).join("");
/**
 * iOS'ta tarayıcı geri çağrı vermeden kapanırsa (altındaki ekran kapandığında) yerel modül oturumu
 * açık sayar ve sonraki her denemeyi reddeder. Yeni oturumdan önce eskisi bırakılır.
 */
function releaseStaleAuthSession(): void {
  if (Platform.OS === "ios") WebBrowser.dismissAuthSession();
}

const sha256 = (value: string, encoding: Crypto.CryptoEncoding) =>
  Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value, { encoding });

function older(current: string, minimum: string): boolean {
  const a = current.split(".").map(Number);
  const b = minimum.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  }
  return false;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [me, setMe] = useState<MobileMe | null>(null);
  const [config, setConfig] = useState<MobileConfig | null>(null);

  const apply = useCallback(async (token: string | null) => {
    setApiToken(token);
    await prefs.setToken(token);
    setSignedIn(token !== null);
    setMe(token ? await api<MobileMe>("me").catch(() => null) : null);
  }, []);

  const refresh = useCallback(async () => {
    const token = await prefs.token();
    setSessionId(await prefs.sessionId());
    setApiToken(token);
    setSignedIn(token !== null);
    // Arayüz ağı beklemez: yavaş bağlantıda ekran hemen açılır, değerler gelince dolar.
    setReady(true);
    const [nextConfig, nextMe] = await Promise.all([
      api<MobileConfig>("config").catch(() => null),
      token ? api<MobileMe>("me").catch(() => null) : null,
    ]);
    if (nextConfig) setConfig(nextConfig);
    setMe(nextMe);
    return nextConfig !== null;
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => void apply(null));
    refresh().catch(() => setReady(true));
  }, [apply, refresh]);

  // Açılışta sunucuya ulaşılamadıysa ayarlar gelene kadar yeniden denenir.
  useEffect(() => {
    if (config || !ready) return;
    const timer = setInterval(() => void refresh().catch(() => {}), 10_000);
    return () => clearInterval(timer);
  }, [config, ready, refresh]);

  const signInWithBrowser = useCallback(
    async (provider: "google" | "apple" | "email") => {
      // PKCE: kod uygulamaya döndüğünde yalnız doğrulayıcıyı bilen değiştirebilir.
      const verifier = randomHex();
      const state = randomHex().slice(0, 32);
      const challenge = BASE64URL(await sha256(verifier, Crypto.CryptoEncoding.BASE64));
      const url = `${API_ROOT}/auth/start?${new URLSearchParams({ provider, challenge, state })}`;
      releaseStaleAuthSession();
      const result = await WebBrowser.openAuthSessionAsync(url, "manicepte://auth", {
        preferEphemeralSession: true,
      });
      if (result.type !== "success") return false;
      const query = new URLSearchParams(result.url.split("?")[1] ?? "");
      const code = query.get("code");
      if (!code || query.get("state") !== state) return false;
      const { token } = await api<{ token: string }>("auth/exchange", {
        method: "POST",
        body: { code, verifier },
      });
      await apply(token);
      return true;
    },
    [apply],
  );

  const signInWithApple = useCallback(async () => {
    const rawNonce = randomHex();
    let credential: AppleAuthentication.AppleAuthenticationCredential;
    try {
      credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        ],
        nonce: await sha256(rawNonce, Crypto.CryptoEncoding.HEX),
      });
    } catch (error) {
      // Vazgeçmek sessizdir; gerçek hata giriş ekranında gösterilir.
      if ((error as { code?: string }).code === "ERR_REQUEST_CANCELED") return false;
      throw error;
    }
    if (!credential.identityToken) return false;
    const displayName = [credential.fullName?.givenName, credential.fullName?.familyName]
      .filter(Boolean)
      .join(" ");
    const { token } = await api<{ token: string }>("auth/apple", {
      method: "POST",
      body: { identityToken: credential.identityToken, rawNonce, displayName: displayName || null },
    });
    await apply(token);
    return true;
  }, [apply]);

  const signOut = useCallback(async () => {
    await api("auth/sign-out", { method: "POST", body: {} }).catch(() => {});
    await apply(null);
    await clearImageCache();
  }, [apply]);

  const deleteAccount = useCallback(async () => {
    let appleAuthorizationCode: string | undefined;
    if (me?.appleLinked && (await AppleAuthentication.isAvailableAsync())) {
      // Apple iznini iptal edebilmek için taze bir yetki kodu gerekir; vazgeçilirse silme durur.
      const credential = await AppleAuthentication.signInAsync({ requestedScopes: [] });
      appleAuthorizationCode = credential.authorizationCode ?? undefined;
    }
    await api("me", { method: "DELETE", body: { appleAuthorizationCode } });
    await apply(null);
    await clearImageCache();
  }, [apply, me]);

  const updateRequired = config
    ? older(Constants.expoConfig?.version ?? "1.0.0", config.minVersion)
    : false;

  return (
    <Context.Provider
      value={{
        ready,
        signedIn,
        me,
        config,
        updateRequired,
        refresh,
        signInWithBrowser,
        signInWithApple,
        signOut,
        deleteAccount,
      }}
    >
      {children}
    </Context.Provider>
  );
}
