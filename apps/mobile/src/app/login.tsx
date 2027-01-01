import * as AppleAuthentication from "expo-apple-authentication";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Platform, StyleSheet } from "react-native";
import { AGE_NOTICE } from "../lib/age";
import { API_URL, errorText } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Button, T } from "../ui/base";
import { GoogleButton } from "../ui/google-button";
import { ScreenScroll } from "../ui/screen";
import { useTheme } from "../ui/theme";

export default function Login() {
  const { signInWithBrowser, signInWithApple } = useAuth();
  const { isDark } = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nativeApple, setNativeApple] = useState(false);

  useEffect(() => {
    if (Platform.OS === "ios") void AppleAuthentication.isAvailableAsync().then(setNativeApple);
  }, []);

  async function run(name: string, signIn: () => Promise<boolean>) {
    setBusy(name);
    setError(null);
    try {
      if (await signIn()) router.back();
    } catch (caught) {
      // Ekrandaki metin geneldir; geliştirme sırasında gerçek neden kayda yazılır.
      if (__DEV__) console.log(`sign-in (${name}) failed:`, (caught as Error).message);
      setError(errorText(caught));
    } finally {
      setBusy(null);
    }
  }

  return (
    <ScreenScroll contentStyle={styles.body}>
      <T tone="muted">
        Giriş yaparak yapay zekâ ile sohbet edebilir, fotoğrafla arayabilir ve sohbetlerini web ile
        eşitleyebilirsin.
      </T>
      {nativeApple ? (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
          buttonStyle={
            isDark
              ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
              : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
          }
          cornerRadius={14}
          style={styles.apple}
          onPress={() => void run("apple", signInWithApple)}
        />
      ) : (
        <Button
          label="Apple ile devam et"
          kind="secondary"
          busy={busy === "apple"}
          onPress={() => void run("apple", () => signInWithBrowser("apple"))}
        />
      )}
      <GoogleButton
        busy={busy === "google"}
        onPress={() => void run("google", () => signInWithBrowser("google"))}
      />
      <Button
        label="E-posta ile devam et"
        kind="secondary"
        busy={busy === "email"}
        onPress={() => void run("email", () => signInWithBrowser("email"))}
      />
      {error ? (
        <T tone="alert" accessibilityLiveRegion="assertive">
          {error}
        </T>
      ) : null}
      <T variant="small" tone="muted">
        Devam ederek Kullanım Koşulları'nı kabul etmiş ve Gizlilik Politikası'nı okuduğunu onaylamış
        olursun.
      </T>
      <T variant="small" tone="muted">
        {AGE_NOTICE}
      </T>
      <Button
        label="Kullanım Koşulları"
        kind="plain"
        onPress={() => void Linking.openURL(`${API_URL}/kosullar`)}
      />
      <Button
        label="Gizlilik Politikası"
        kind="plain"
        onPress={() => void Linking.openURL(`${API_URL}/gizlilik`)}
      />
    </ScreenScroll>
  );
}

const styles = StyleSheet.create({
  body: { padding: 20, gap: 12 },
  apple: { height: 48 },
});
