/**
 * Referans düzenli tanıtım (Onboarding V4): düz açık zemin, üstte sahne, altta ortalı iki satır başlık,
 * gri açıklama ve tam genişlik siyah hap düğme. Kayıt/giriş yok; bitince normal ana sayfa açılır.
 * Ölçüler referans videonun oranlarından: kenar boşluğu 20, düğme 56 yüksek, başlık 28/35.
 * Üç adım: bildirim adımı push altyapısı hazır olunca gerçek sistem izniyle geri eklenecek (#848).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AGE_NOTICE } from "../../../lib/age";
import { fonts, useTheme } from "../../theme";
import { AssistantScene, SearchScene, SmartScene } from "./scenes";

const LAST = 2;
const COPY = [
  [
    "Ne aradığını söyle, gerisini bize bırak.",
    "İhtiyacına ve bütçene uygun ürünleri ManiCepte ile keşfet.",
  ],
  ["Aradığın ürünü dilediğin gibi bul.", "Fotoğraf yükle, bağlantı paylaş veya ne aradığını yaz."],
  [
    "Daha akıllı alışveriş yap.",
    "Fiyatları karşılaştır, alternatifleri keşfet ve sana uygun ürünü seç.",
  ],
] as const;
const BUTTON = ["Devam", "Devam", "Başla"] as const;

export function DupeOnboarding({ onFinish }: { onFinish: (result: "done" | "skipped") => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const compact = useWindowDimensions().height < 700;
  const [step, setStep] = useState(0);
  const finished = useRef(false);

  const finish = useCallback(
    (result: "done" | "skipped") => {
      if (finished.current) return;
      finished.current = true;
      onFinish(result);
    },
    [onFinish],
  );

  const go = useCallback((next: number) => {
    if (next < 0 || next > LAST) return;
    setStep(next);
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (step > 0) {
        go(step - 1);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [step, go]);

  const [title, sub] = COPY[step] ?? COPY[0];

  return (
    <View style={[styles.root, { backgroundColor: colors.paper, paddingTop: insets.top }]}>
      <View style={styles.stage}>
        <Animated.View
          key={step}
          entering={FadeIn.duration(400)}
          exiting={FadeOut.duration(200)}
          style={StyleSheet.absoluteFill}
        >
          {step === 0 ? <AssistantScene /> : null}
          {step === 1 ? <SearchScene /> : null}
          {step === 2 ? <SmartScene /> : null}
        </Animated.View>
        {step > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tanıtımı atla"
            hitSlop={12}
            onPress={() => finish("skipped")}
            style={styles.skip}
          >
            <Text style={{ fontFamily: fonts.regular, fontSize: 15, color: colors.inkMuted }}>
              Atla
            </Text>
          </Pressable>
        ) : null}
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 8 }]}>
        <View style={[styles.copy, { height: compact ? 150 : 176 }]}>
          <Animated.View
            key={step}
            entering={FadeIn.duration(350).delay(120)}
            exiting={FadeOut.duration(150)}
            style={styles.copyInner}
          >
            <Text
              accessibilityRole="header"
              style={[styles.title, compact && styles.titleSmall, { color: colors.ink }]}
            >
              {title}
            </Text>
            <Text style={[styles.sub, { color: colors.inkMuted }]}>{sub}</Text>
          </Animated.View>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => (step < LAST ? go(step + 1) : finish("done"))}
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: colors.actionBg, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={[styles.buttonText, { color: colors.actionInk }]}>{BUTTON[step]}</Text>
        </Pressable>
        <View style={styles.slot}>
          {step === 0 ? (
            <Text style={[styles.age, { color: colors.inkSecondary }]}>{AGE_NOTICE}</Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  stage: { flex: 1 },
  skip: { position: "absolute", top: 22, right: 22, minHeight: 32, justifyContent: "center" },
  bottom: { paddingHorizontal: 20 },
  copy: { marginBottom: 20 },
  copyInner: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "flex-end" },
  title: {
    fontFamily: fonts.bold,
    fontSize: 28,
    lineHeight: 35,
    textAlign: "center",
    letterSpacing: -0.4,
    paddingHorizontal: 6,
  },
  sub: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 24,
    textAlign: "center",
    marginTop: 10,
  },
  titleSmall: { fontSize: 24, lineHeight: 30 },
  slot: { height: 60, justifyContent: "center", alignItems: "center", paddingTop: 4 },
  age: { fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 17, textAlign: "center" },
  button: { height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  buttonText: { fontFamily: fonts.semibold, fontSize: 16 },
});
