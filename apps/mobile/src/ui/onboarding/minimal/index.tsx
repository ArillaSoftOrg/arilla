/**
 * Sade tanıtım (Onboarding V3): dört ekran. Sabit alt blok (başlık, tek cümle, düğme) ve yalnız ürünle
 * anlatan üst sahne. Kayıt/giriş yok; bitince uygulama normal ana sayfasını açar.
 */
import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AGE_NOTICE } from "../../../lib/age";
import { PUSH_READY } from "../../../lib/onboarding";
import { fonts, useTheme } from "../../theme";
import { useCompact } from "./common";
import { Banner, PermissionPreview } from "./overlays";
import { AssistantScene, DropsScene, SearchScene, SmartScene } from "./scenes";

const LAST = 3;
const COPY = [
  ["Ne istediğini anlat", "Bütçeni ve ihtiyacını yaz, ürünleri birlikte bulalım."],
  ["Fotoğraf, bağlantı ya da yazı", "Elindeki ne olursa olsun aramaya başla."],
  ["Akıllı alışveriş", "Alternatifleri, fiyatları ve yapay zekâ özetini tek yerde gör."],
  ["Fiyatı düşeni kaçırma", "İstersen fiyat düştüğünde haber verelim."],
] as const;

export function MinimalOnboarding({
  onFinish,
}: {
  onFinish: (result: "done" | "skipped") => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const compact = useCompact();
  const [step, setStep] = useState(0);
  const [banner, setBanner] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const finished = useRef(false);

  const finish = useCallback(
    (result: "done" | "skipped", delay = 0) => {
      if (finished.current) return;
      finished.current = true;
      setTimeout(() => onFinish(result), delay);
    },
    [onFinish],
  );

  const go = useCallback((next: number) => {
    if (next < 0 || next > LAST) return;
    setBanner(false);
    setStep(next);
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (dialog) {
        setDialog(false);
        return true;
      }
      if (step > 0) {
        go(step - 1);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [step, dialog, go]);

  const grant = (ok: boolean) => {
    setDialog(false);
    setToast(
      ok ? "İzin verildi (önizleme, gerçek izin istenmedi)" : "İstersen sonra Ayarlar'dan açarsın",
    );
    finish("done", 1400);
  };

  const [title, sub] = COPY[step] ?? COPY[0];
  return (
    <View
      style={[
        styles.root,
        { backgroundColor: colors.paper, paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
    >
      <View style={styles.top}>
        {step > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Geri"
            hitSlop={8}
            onPress={() => go(step - 1)}
            style={styles.topBtn}
          >
            <Ionicons name="chevron-back" size={24} color={colors.inkSecondary} />
          </Pressable>
        ) : (
          <View style={styles.topBtn} />
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tanıtımı atla"
          hitSlop={8}
          onPress={() => finish("skipped")}
          style={styles.topBtn}
        >
          <Text style={{ fontFamily: fonts.regular, fontSize: 15, color: colors.inkMuted }}>
            Atla
          </Text>
        </Pressable>
      </View>

      <View style={styles.stage}>
        <Animated.View
          key={step}
          entering={FadeIn.duration(450)}
          exiting={FadeOut.duration(180)}
          style={StyleSheet.absoluteFill}
        >
          {step === 0 ? <AssistantScene /> : null}
          {step === 1 ? <SearchScene /> : null}
          {step === 2 ? <SmartScene /> : null}
          {step === 3 ? <DropsScene onBanner={setBanner} /> : null}
        </Animated.View>
      </View>

      <View style={[styles.bottom, { paddingBottom: compact ? 10 : 18 }]}>
        <View style={styles.dots}>
          {[0, 1, 2, 3].map((i) => (
            <View
              key={i}
              style={[
                styles.dot,
                { backgroundColor: i === step ? colors.ink : colors.line },
                i === step && styles.dotOn,
              ]}
            />
          ))}
        </View>
        <View style={[styles.copy, { height: compact ? 104 : 116 }]}>
          <Animated.View
            key={step}
            entering={FadeIn.duration(400).delay(150)}
            exiting={FadeOut.duration(120)}
            style={styles.copyInner}
          >
            <Text
              accessibilityRole="header"
              style={[styles.title, { color: colors.ink, fontSize: compact ? 24 : 27 }]}
            >
              {title}
            </Text>
            <Text style={[styles.sub, { color: colors.inkMuted }]}>{sub}</Text>
          </Animated.View>
        </View>

        {step === LAST && !PUSH_READY ? (
          <Text style={[styles.note, { color: colors.inkMuted }]}>
            Önizleme: bildirimler mobilde henüz hazır değil, gerçek izin istenmez.
          </Text>
        ) : null}

        {step < LAST ? (
          <Pill label="Devam" onPress={() => go(step + 1)} />
        ) : (
          <>
            <Pill label="Bildirimleri etkinleştir" onPress={() => setDialog(true)} />
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setToast("İstersen sonra Ayarlar'dan açarsın");
                finish("done", 1100);
              }}
              style={styles.later}
            >
              <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: colors.inkSecondary }}>
                Şimdi değil
              </Text>
            </Pressable>
          </>
        )}
        {step === 0 ? (
          <Text style={[styles.age, { color: colors.inkMuted }]}>{AGE_NOTICE}</Text>
        ) : null}
      </View>

      <Banner show={banner} top={insets.top + 4} />
      {dialog ? <PermissionPreview onChoose={grant} /> : null}
      {toast ? (
        <View pointerEvents="none" style={[styles.toast, { bottom: insets.bottom + 110 }]}>
          <View style={[styles.toastBox, { backgroundColor: colors.featureBg }]}>
            <Text style={[styles.toastText, { color: colors.featureInk }]}>{toast}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Pill({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        { backgroundColor: colors.actionBg, opacity: pressed ? 0.8 : 1 },
      ]}
    >
      <Text style={[styles.pillText, { color: colors.actionInk }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: {
    height: 48,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 14,
  },
  topBtn: { minWidth: 44, height: 44, alignItems: "center", justifyContent: "center" },
  stage: { flex: 1 },
  bottom: { paddingHorizontal: 20, gap: 0 },
  dots: { flexDirection: "row", justifyContent: "center", gap: 6, marginBottom: 14 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dotOn: { width: 16 },
  copy: { marginBottom: 14 },
  copyInner: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 8,
  },
  title: { fontFamily: fonts.semibold, lineHeight: 32, textAlign: "center", letterSpacing: -0.3 },
  sub: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 21,
    textAlign: "center",
    maxWidth: 310,
  },
  note: { fontFamily: fonts.regular, fontSize: 12, textAlign: "center", marginBottom: 10 },
  pill: { height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  pillText: { fontFamily: fonts.semibold, fontSize: 16 },
  later: { height: 48, alignItems: "center", justifyContent: "center", marginTop: 2 },
  age: {
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 15,
    textAlign: "center",
    marginTop: 10,
  },
  toast: { position: "absolute", left: 22, right: 22, alignItems: "center" },
  toastBox: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  toastText: { fontFamily: fonts.regular, fontSize: 14 },
});
