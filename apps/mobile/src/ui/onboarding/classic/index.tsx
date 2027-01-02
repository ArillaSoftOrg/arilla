/**
 * İlk açılış tanıtımı (Onboarding V2): dört ekran. Kayıt/giriş ekranı, kayıt istemi ve ana sayfa
 * önizlemesi yoktur; bitince uygulama normal ana sayfasını açar.
 */
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  SlideInLeft,
  SlideInRight,
  SlideOutLeft,
  SlideOutRight,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AGE_NOTICE } from "../../../lib/age";
import { PUSH_READY } from "../../../lib/onboarding";
import { Button, T } from "../../base";
import { fonts, useTheme } from "../../theme";
import { Assistant } from "./assistant";
import { Drops } from "./drops";
import { useCompact } from "./parts";
import { Search } from "./search";
import { Smart } from "./smart";

const LAST = 3;

export function ClassicOnboarding({
  onFinish,
}: {
  onFinish: (result: "done" | "skipped") => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const compact = useCompact();
  const [nav, setNav] = useState({ step: 0, dir: 1 });
  const { step, dir } = nav;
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
    setNav((n) => ({ step: next, dir: next >= n.step ? 1 : -1 }));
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
      ok ? "İzin verildi (önizleme; gerçek izin istenmedi)" : "İstersen sonra Ayarlar'dan açarsın",
    );
    finish("done", 1400);
  };

  const Scene = [Assistant, Search, Smart, null][step];
  const entering = (dir > 0 ? SlideInRight : SlideInLeft)
    .duration(420)
    .easing(Easing.out(Easing.cubic));
  const exiting = (dir > 0 ? SlideOutLeft : SlideOutRight).duration(260);

  return (
    <View
      style={[
        styles.root,
        { backgroundColor: colors.paper, paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
    >
      <View style={styles.top}>
        <View style={styles.prog}>
          {[0, 1, 2, 3].map((i) => (
            <Segment key={i} filled={i <= step} />
          ))}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tanıtımı atla"
          hitSlop={8}
          onPress={() => finish("skipped")}
          style={styles.skip}
        >
          <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: colors.inkSecondary }}>
            Atla
          </Text>
        </Pressable>
      </View>

      <View style={styles.stage}>
        <Animated.View
          key={step}
          entering={entering}
          exiting={exiting}
          style={StyleSheet.absoluteFill}
        >
          {Scene ? <Scene /> : <Drops onBanner={setBanner} />}
        </Animated.View>
      </View>

      <View style={[styles.foot, { paddingBottom: compact ? 8 : 14 }]}>
        {step === 0 ? (
          <T variant="small" tone="muted" style={styles.center}>
            {AGE_NOTICE}
          </T>
        ) : null}
        {step === LAST && !PUSH_READY ? (
          <View style={[styles.review, { borderColor: colors.warning }]}>
            <Text style={[styles.reviewText, { color: colors.warning }]}>
              Tasarım önizlemesi: Fiyatı Düşenler ve bildirimler mobilde henüz hazır değil.
              Aşağıdaki izin penceresi yalnızca önizlemedir; gerçek izin istenmez.
            </Text>
          </View>
        ) : null}
        <View style={styles.buttons}>
          {step > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Geri"
              onPress={() => go(step - 1)}
              style={[
                styles.back,
                { borderColor: colors.lineStrong, backgroundColor: colors.surfaceRaised },
              ]}
            >
              <Ionicons name="chevron-back" size={22} color={colors.ink} />
            </Pressable>
          ) : null}
          {step < LAST ? (
            <Button label="İleri" onPress={() => go(step + 1)} style={styles.flex} />
          ) : (
            <>
              <Button
                label="Bildirimleri etkinleştir"
                onPress={() => setDialog(true)}
                style={styles.flex}
              />
              <Button
                label="Şimdi değil"
                kind="plain"
                onPress={() => {
                  setToast("İstersen sonra Ayarlar'dan açarsın");
                  finish("done", 1100);
                }}
              />
            </>
          )}
        </View>
      </View>

      <Banner show={banner} top={insets.top + 4} />
      {dialog ? <PermissionPreview onChoose={grant} /> : null}
      {toast ? (
        <View pointerEvents="none" style={[styles.toast, { bottom: insets.bottom + 92 }]}>
          <View style={[styles.toastBox, { backgroundColor: colors.featureBg }]}>
            <Ionicons name="checkmark-circle" size={18} color={colors.featureAccent} />
            <Text style={[styles.toastText, { color: colors.featureInk }]}>{toast}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Segment({ filled }: { filled: boolean }) {
  const { colors } = useTheme();
  const p = useSharedValue(filled ? 1 : 0);
  useEffect(() => {
    p.value = withTiming(filled ? 1 : 0, { duration: 500, easing: Easing.out(Easing.cubic) });
  }, [filled, p]);
  const fill = useAnimatedStyle(() => ({ width: `${p.value * 100}%` }));
  return (
    <View style={[styles.seg, { backgroundColor: colors.line }]}>
      <Animated.View style={[styles.segFill, { backgroundColor: colors.ink }, fill]} />
    </View>
  );
}

/** Sistem bildirimi afişi (yalnız görsel önizleme; gerçek bildirim gönderilmez). */
function Banner({ show, top }: { show: boolean; top: number }) {
  const { colors } = useTheme();
  const y = useSharedValue(-160);
  useEffect(() => {
    y.value = withTiming(show ? 0 : -160, {
      duration: show ? 600 : 500,
      easing: show ? Easing.out(Easing.back(1.2)) : Easing.in(Easing.cubic),
    });
  }, [show, y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.banner,
        {
          top,
          backgroundColor: colors.surfaceRaised,
          borderColor: colors.line,
          borderRadius: Platform.OS === "ios" ? 22 : 26,
        },
        style,
      ]}
    >
      <Image
        source={require("../../../../assets/mark.png")}
        style={styles.bannerIcon}
        accessible={false}
      />
      <View style={styles.flex}>
        <View style={styles.bannerHead}>
          <Text style={[styles.bannerMeta, { color: colors.inkMuted }]}>ManiCepte</Text>
          <Text style={[styles.bannerMeta, { color: colors.inkMuted }]}>şimdi</Text>
        </View>
        <Text style={[styles.bannerTitle, { color: colors.ink }]}>Fiyat düştü</Text>
        <Text style={[styles.bannerBody, { color: colors.ink }]}>
          Siyah zincirli omuz çantası artık 1.290 TL
        </Text>
      </View>
    </Animated.View>
  );
}

/** Sistem izin penceresinin görünümü. Gerçek izin isteği DEĞİLDİR (bildirim altyapısı hazır değil). */
function PermissionPreview({ onChoose }: { onChoose: (granted: boolean) => void }) {
  const { colors } = useTheme();
  const ios = Platform.OS === "ios";
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(1, { duration: 300, easing: Easing.out(Easing.cubic) });
  }, [p]);
  const box = useAnimatedStyle(() => ({
    opacity: p.value,
    transform: [{ scale: 0.92 + 0.08 * p.value }],
  }));
  const scrim = useAnimatedStyle(() => ({ opacity: p.value }));
  return (
    <View style={styles.dlgRoot}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, scrim]} />
      <Animated.View style={[styles.dlgWrap, box]}>
        <View style={[styles.previewTag, { backgroundColor: colors.featureBg }]}>
          <Text style={[styles.previewTagText, { color: colors.featureInk }]}>
            Önizleme · gerçek izin istenmez
          </Text>
        </View>
        {ios ? (
          <View style={[styles.ios, { backgroundColor: colors.surfaceRaised }]}>
            <View style={styles.iosBody}>
              <Text style={[styles.iosTitle, { color: colors.ink }]}>
                “ManiCepte” Sana Bildirim Göndermek İstiyor
              </Text>
              <Text style={[styles.iosText, { color: colors.ink }]}>
                Bildirimler uyarı, ses ve simge rozetleri içerebilir. Bunları Ayarlar'dan
                düzenleyebilirsin.
              </Text>
            </View>
            <View style={[styles.iosBtns, { borderColor: colors.line }]}>
              <Pressable style={styles.iosBtn} onPress={() => onChoose(false)}>
                <Text style={[styles.iosBtnText, { color: colors.verified }]}>İzin Verme</Text>
              </Pressable>
              <View style={[styles.iosSep, { backgroundColor: colors.line }]} />
              <Pressable style={styles.iosBtn} onPress={() => onChoose(true)}>
                <Text
                  style={[
                    styles.iosBtnText,
                    { color: colors.verified, fontFamily: fonts.semibold },
                  ]}
                >
                  İzin Ver
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={[styles.and, { backgroundColor: colors.surfaceRaised }]}>
            <Ionicons
              name="notifications-outline"
              size={24}
              color={colors.ink}
              style={styles.andIcon}
            />
            <Text style={[styles.andTitle, { color: colors.ink }]}>
              ManiCepte uygulamasının sana bildirim göndermesine izin verilsin mi?
            </Text>
            <Pressable
              style={[styles.andBtn, { backgroundColor: colors.accent }]}
              onPress={() => onChoose(true)}
            >
              <Text style={[styles.andBtnText, { color: colors.accentForeground }]}>İzin ver</Text>
            </Pressable>
            <Pressable style={styles.andBtn} onPress={() => onChoose(false)}>
              <Text style={[styles.andBtnText, { color: colors.ink }]}>İzin verme</Text>
            </Pressable>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  center: { textAlign: "center" },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingLeft: 22,
    paddingRight: 12,
    minHeight: 44,
  },
  prog: { flex: 1, flexDirection: "row", gap: 5 },
  seg: { flex: 1, height: 4, borderRadius: 4, overflow: "hidden" },
  segFill: { height: "100%" },
  skip: {
    minHeight: 44,
    minWidth: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  stage: { flex: 1, overflow: "hidden" },
  foot: { paddingHorizontal: 22, paddingTop: 10, gap: 10 },
  buttons: { flexDirection: "row", alignItems: "center", gap: 10 },
  back: {
    width: 52,
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  review: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  reviewText: { fontFamily: fonts.regular, fontSize: 11.5, lineHeight: 15 },
  toast: { position: "absolute", left: 22, right: 22, alignItems: "center" },
  toastBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  toastText: { fontFamily: fonts.regular, fontSize: 14, flexShrink: 1 },
  banner: {
    position: "absolute",
    left: 10,
    right: 10,
    borderWidth: 1,
    padding: 12,
    flexDirection: "row",
    gap: 11,
    alignItems: "flex-start",
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  bannerIcon: { width: 38, height: 38, borderRadius: 9 },
  bannerHead: { flexDirection: "row", justifyContent: "space-between", marginBottom: 2 },
  bannerMeta: { fontFamily: fonts.regular, fontSize: 11.5 },
  bannerTitle: { fontFamily: fonts.semibold, fontSize: 13.5 },
  bannerBody: { fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 18 },
  dlgRoot: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 50,
  },
  dlgWrap: { alignItems: "center", gap: 10 },
  previewTag: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  previewTagText: { fontFamily: fonts.medium, fontSize: 11.5 },
  ios: { width: 270, borderRadius: 14, overflow: "hidden" },
  iosBody: { padding: 18, paddingBottom: 16, alignItems: "center", gap: 4 },
  iosTitle: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22, textAlign: "center" },
  iosText: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 17, textAlign: "center" },
  iosBtns: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth },
  iosBtn: { flex: 1, paddingVertical: 12, alignItems: "center" },
  iosSep: { width: StyleSheet.hairlineWidth },
  iosBtnText: { fontFamily: fonts.regular, fontSize: 17 },
  and: { width: 312, borderRadius: 28, padding: 24, paddingBottom: 18 },
  andIcon: { alignSelf: "center", marginBottom: 14 },
  andTitle: {
    fontFamily: fonts.regular,
    fontSize: 19,
    lineHeight: 25,
    textAlign: "center",
    marginBottom: 22,
  },
  andBtn: { paddingVertical: 12, borderRadius: 20, alignItems: "center", marginTop: 4 },
  andBtnText: { fontFamily: fonts.medium, fontSize: 14 },
});
