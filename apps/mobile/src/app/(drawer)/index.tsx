import { Image } from "expo-image";
import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { errorText } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useConsent } from "../../lib/consent";
import { createChat, type Draft, newRequestKey } from "../../lib/send";
import { T } from "../../ui/base";
import { Composer } from "../../ui/composer";

export default function Home() {
  const { signedIn } = useAuth();
  const ensureConsent = useConsent();
  const insets = useSafeAreaInsets();
  const [error, setError] = useState<string | null>(null);
  // Aynı taslağın tekrar denemesi aynı anahtarı kullanır.
  const [key, setKey] = useState(newRequestKey);

  async function send(draft: Draft): Promise<boolean> {
    setError(null);
    if (!signedIn) {
      // Misafir: model çağrısı yok, katalog araması (web ile aynı kural).
      if (draft.photo || /https?:\/\//i.test(draft.text)) {
        setError("Fotoğraf ya da bağlantıyla aramak için önce giriş yap.");
        router.push("/login");
        return false;
      }
      router.push({ pathname: "/chat/guest", params: { q: draft.text } });
      return true;
    }
    try {
      if (!(await ensureConsent(draft.photo !== null))) return false;
      const id = await createChat(draft, key);
      setKey(newRequestKey());
      router.navigate({ pathname: "/chat/[id]", params: { id, fresh: "1" } });
      return true;
    } catch (caught) {
      setError(errorText(caught));
      return false;
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior="padding"
      keyboardVerticalOffset={insets.top + 56}
    >
      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Image
          source={require("../../../assets/mark.png")}
          style={styles.mark}
          accessible={false}
        />
        <T variant="title" style={styles.center} accessibilityRole="header">
          Bugün ne arıyorsun?
        </T>
        <T tone="muted" style={styles.center}>
          Bir ürün bul, aynısını veya benzerini farklı mağazalarda karşılaştır.
        </T>
        <Composer onSend={send} placeholder="Ne aradığını anlat veya bağlantı yapıştır…" />
        {error ? (
          <T tone="alert" style={styles.center} accessibilityLiveRegion="assertive">
            {error}
          </T>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { flexGrow: 1, justifyContent: "center", padding: 20, gap: 16 },
  mark: { width: 64, height: 64, alignSelf: "center" },
  center: { textAlign: "center" },
});
