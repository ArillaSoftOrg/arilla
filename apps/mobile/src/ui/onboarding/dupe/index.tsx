/**
 * Referans düzenli tanıtım (Onboarding V4): düz açık zemin, üstte sahne, altta ortalı iki satır başlık,
 * gri açıklama ve tam genişlik siyah hap düğme. Kayıt/giriş yok; bitince normal ana sayfa açılır.
 * Ölçüler referans videonun oranlarından: kenar boşluğu 20, düğme 56 yüksek, başlık 28/35.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AGE_NOTICE } from "../../../lib/age";
import { PUSH_READY } from "../../../lib/onboarding";
import { fonts, useTheme } from "../../theme";
import { Banner, PermissionPreview } from "../minimal/overlays";
import { AssistantScene, DROP_BANNER, DropsScene, SearchScene, SmartScene } from "./scenes";

const LAST = 3;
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
  [
    "Fiyatı düştüğünde ilk sen öğren.",
    "Takip ettiğin ürünlerin fiyatı düştüğünde sana haber verelim.",
  ],
] as const;
const BUTTON = ["Devam", "Devam", "Devam", "Bildirimleri etkinleştir"] as const;
const PREVIEW_NOTE = "Önizleme: bildirimler henüz hazır değil, gerçek bildirim ve izin istenmez.";

export function DupeOnboarding({ onFinish }: { onFinish: (result: "done" | "skipped") => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const compact = useWindowDimensions().height < 700;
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
  const note = step === LAST && !PUSH_READY ? PREVIEW_NOTE : null;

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
          {step === 3 ? <DropsScene onBanner={setBanner} /> : null}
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
            {note ? (
              <Text style={[styles.note, { color: colors.inkSecondary }]}>{note}</Text>
            ) : null}
          </Animated.View>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => (step < LAST ? go(step + 1) : setDialog(true))}
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: colors.actionBg, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={[styles.buttonText, { color: colors.actionInk }]}>{BUTTON[step]}</Text>
        </Pressable>
        <View style={styles.slot}>
          {step === LAST ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Şimdi değil, bildirimleri açmadan devam et"
              hitSlop={8}
              onPress={() => {
                setToast("İstersen sonra Ayarlar'dan açarsın");
                finish("done", 1100);
              }}
              style={styles.later}
            >
              <Text style={[styles.laterText, { color: colors.ink }]}>Şimdi değil</Text>
            </Pressable>
          ) : null}
          {step === 0 ? (
            <Text style={[styles.age, { color: colors.inkSecondary }]}>{AGE_NOTICE}</Text>
          ) : null}
        </View>
      </View>

      <Banner show={banner} top={insets.top + 4} body={DROP_BANNER} />
      {dialog ? <PermissionPreview onChoose={grant} /> : null}
      {toast ? (
        <View pointerEvents="none" style={[styles.toast, { bottom: insets.bottom + 100 }]}>
          <View style={[styles.toastBox, { backgroundColor: colors.featureBg }]}>
            <Text style={{ fontFamily: fonts.regular, fontSize: 14, color: colors.featureInk }}>
              {toast}
            </Text>
          </View>
        </View>
      ) : null}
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
  note: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 8,
  },
  slot: { height: 60, justifyContent: "center", alignItems: "center", paddingTop: 4 },
  later: { minHeight: 48, minWidth: 160, alignItems: "center", justifyContent: "center" },
  laterText: { fontFamily: fonts.semibold, fontSize: 16 },
  age: { fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 17, textAlign: "center" },
  button: { height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  buttonText: { fontFamily: fonts.semibold, fontSize: 16 },
  toast: { position: "absolute", left: 22, right: 22, alignItems: "center" },
  toastBox: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
});
