import { Image } from "expo-image";
import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { errorText } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useConsent } from "../../lib/consent";
import { requestKeys } from "../../lib/request-key";
import { createChat, type Draft, newRequestKey } from "../../lib/send";
import { T } from "../../ui/base";
import { useAnchor } from "../../ui/brand-anchor";
import { Composer } from "../../ui/composer";
import { ComposerScreen } from "../../ui/screen";

export default function Home() {
  const { signedIn, me } = useAuth();
  const name = me?.user.displayName?.trim().split(/\s+/)[0];
  const ensureConsent = useConsent();
  const markAnchor = useAnchor("mark");
  const [error, setError] = useState<string | null>(null);
  // Aynı taslağın tekrar denemesi aynı anahtarı kullanır.
  const [keys] = useState(() => requestKeys(newRequestKey));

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
      const id = await createChat(draft, keys.for(draft));
      keys.reset();
      router.navigate({ pathname: "/chat/[id]", params: { id, fresh: "1" } });
      return true;
    } catch (caught) {
      setError(errorText(caught));
      return false;
    }
  }

  return (
    <ComposerScreen>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {/* Açılış animasyonunun görünürlüğünü yönettiği gerçek logo (bkz. ui/brand-anchor.tsx). */}
        <View ref={markAnchor.ref} collapsable={false} style={styles.mark}>
          <Animated.View style={markAnchor.style}>
            <Image
              source={require("../../../assets/mark.png")}
              style={styles.markImage}
              accessible={false}
            />
          </Animated.View>
        </View>
        <T variant="title" style={styles.center} accessibilityRole="header">
          {name ? `Merhaba ${name}, bugün ne arıyorsun?` : "Bugün ne arıyorsun?"}
        </T>
      </ScrollView>
      {error ? (
        <T tone="alert" style={styles.error} accessibilityLiveRegion="assertive">
          {error}
        </T>
      ) : null}
      <Composer onSend={send} />
    </ComposerScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 28, gap: 20 },
  mark: { width: 72, height: 72, alignSelf: "center" },
  markImage: { width: 72, height: 72 },
  center: { textAlign: "center" },
  error: { textAlign: "center", paddingHorizontal: 20 },
});
