import type { MobileGuestResult } from "@contract";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, errorText } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useConsent } from "../../lib/consent";
import { createChat, newRequestKey } from "../../lib/send";
import { Button, Chip, Loading, Notice, Sheet, T } from "../../ui/base";
import { ProductGrid } from "../../ui/products";
import { useTheme } from "../../ui/theme";

export default function GuestSearch() {
  const { q } = useLocalSearchParams<{ q?: string }>();
  const query = typeof q === "string" ? q.slice(0, 500) : "";
  const { signedIn } = useAuth();
  const { colors } = useTheme();
  const ensureConsent = useConsent();
  const insets = useSafeAreaInsets();
  const [steps, setSteps] = useState<string[]>([]);
  const [result, setResult] = useState<MobileGuestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState(false);
  const prompted = useRef(false);
  const continued = useRef(false);

  const load = useCallback(async () => {
    setResult(null);
    setError(null);
    try {
      setResult(
        await api<MobileGuestResult>("guest/search", { method: "POST", body: { query, steps } }),
      );
    } catch (caught) {
      setError(errorText(caught));
    }
  }, [query, steps]);

  useEffect(() => {
    if (query) void load();
  }, [load, query]);

  // Giriş önerisi sonuç görünür görünmez, bir kez; kapatılabilir.
  useEffect(() => {
    if (!signedIn && result && !result.question && !prompted.current) {
      prompted.current = true;
      setPrompt(true);
    }
  }, [result, signedIn]);

  // Girişten sonra sohbet korunur.
  useEffect(() => {
    if (!signedIn || !query || continued.current) return;
    continued.current = true;
    void (async () => {
      try {
        const next = await api<{ id: string | null; message: string }>("guest/continue", {
          method: "POST",
          body: { query, steps },
        });
        let id = next.id;
        if (!id) {
          if (!(await ensureConsent(false))) return;
          id = await createChat({ text: next.message, photo: null }, newRequestKey());
        }
        router.dismissTo({ pathname: "/chat/[id]", params: { id } });
      } catch (caught) {
        continued.current = false;
        setError(errorText(caught));
      }
    })();
  }, [signedIn, query, steps, ensureConsent]);

  return (
    <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}>
      <View style={[styles.bubble, { backgroundColor: colors.surface }]}>
        <T>{query}</T>
      </View>
      {result?.answers.map((answer) => (
        <View key={answer} style={[styles.bubble, { backgroundColor: colors.surface }]}>
          <T>{answer}</T>
        </View>
      ))}
      {error ? (
        <Notice
          title="Arama yapılamadı"
          description={error}
          action="Tekrar dene"
          onAction={() => void load()}
        />
      ) : !result ? (
        <Loading label="Mağazalar taranıyor…" />
      ) : result.question ? (
        <View style={styles.gap}>
          <T variant="strong">{result.question.title}</T>
          <View style={styles.wrap}>
            {result.question.options.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                onPress={() => setSteps([...result.steps, option.value])}
              />
            ))}
          </View>
          {result.skipStep ? (
            <Button
              label="Atla"
              kind="plain"
              onPress={() => setSteps([...result.steps, result.skipStep as string])}
            />
          ) : null}
        </View>
      ) : (
        <View style={styles.gap}>
          {result.text ? <T>{result.text}</T> : null}
          <ProductGrid products={result.products} />
          {!signedIn ? (
            <Button label="Giriş yap ve sohbete devam et" onPress={() => router.push("/login")} />
          ) : null}
        </View>
      )}
      <Sheet visible={prompt} onClose={() => setPrompt(false)} title="Sohbete devam et">
        <T>Giriş yaparsan bu arama sohbetine taşınır ve sorularını sorabilirsin.</T>
        <Button
          label="Giriş yap"
          onPress={() => {
            setPrompt(false);
            router.push("/login");
          }}
        />
        <Button label="Şimdi değil" kind="secondary" onPress={() => setPrompt(false)} />
      </Sheet>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14 },
  bubble: { alignSelf: "flex-end", maxWidth: "85%", padding: 12, borderRadius: 16 },
  gap: { gap: 10 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
