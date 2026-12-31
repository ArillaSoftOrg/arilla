import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  interpolateColor,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { anchorOpacity, measureAnchor, measureNode, type ViewNode } from "./brand-anchor";
import { fonts, useTheme } from "./theme";

/**
 * Açılış animasyonu: logo belirir, "ManiCepte" harf harf gelir, üzerinden marka yeşili bir renk
 * dalgası geçer; sonra ana ekrana açılır.
 *
 * Yerel açılış ekranı (splash) yalnız arka plan rengidir; logo bu bileşende belirir, böylece
 * "logo kaybolup yeniden çıkar" sıçraması olmaz. Uygulama içeriği altta yüklenmeye devam eder;
 * intro yalnız hem animasyon bitince hem uygulama hazır olunca çıkar.
 *
 * Çıkış seçenekleri geliştirme sırasında karşılaştırılır (`intro-dev.tsx`); biri seçilince diğerleri silinir:
 * - float (referans): logo ve yazı birlikte hafifçe yukarı süzülüp kaybolur, ana ekran eş zamanlı belirir.
 * - fixed (A): yazı gerçek üst başlığa küçülerek iner; logo yerinde yumuşakça solar.
 * - shrink (B): yazı başlığa iner; logo kendi merkezinde hafifçe küçülerek kaybolur.
 * - sequence (C): yazı başlığa iner; intro logosu tamamen kaybolur, SONRA ana ekran logosu belirir.
 * Hiçbirinde logo başka bir konuma uçmaz. Yazının hedefi gerçek başlığın ölçülen konum/boyutudur.
 */
export type IntroVariant = "float" | "fixed" | "shrink" | "sequence";

type Config = {
  id: IntroVariant;
  label: string;
  /** Giriş süresi (ms). */
  enterMs: number;
  /** Yazı gerçek başlığa iner mi? */
  toTitle: boolean;
};

export const INTRO_VARIANTS: Config[] = [
  { id: "float", label: "Referans", enterMs: 546, toTitle: false },
  { id: "fixed", label: "A Sabit Logo", enterMs: 546, toTitle: true },
  { id: "shrink", label: "B Küçülen Logo", enterMs: 546, toTitle: true },
  { id: "sequence", label: "C Sıralı Geçiş", enterMs: 546, toTitle: true },
];

const WORD = "ManiCepte";
const MARK_SIZE = 104;
/**
 * Dalga rengi: koyu temada marka yeşili; açık zeminde aynı lime tonu okunmadığı için aynı ailenin
 * daha derin tonu. Logonun kendi rengine dokunulmaz.
 */
const WAVE_LIGHT = "#5aa300";

const outCubic = (x: number) => {
  "worklet";
  return 1 - (1 - x) ** 3;
};
/** Hafif aşım; yalnız logonun ölçeğinde, belli belirsiz. */
const outBack = (x: number) => {
  "worklet";
  const c1 = 1.1;
  const c3 = c1 + 1;
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
};
/** `clock` (ms) üzerinde [delay, delay+duration] aralığının eğrilmiş 0..1 ilerlemesi. */
function seg(clock: number, delay: number, duration: number, ease: (x: number) => number) {
  "worklet";
  const x = Math.min(1, Math.max(0, (clock - delay) / duration));
  return ease(x);
}
const clamp01 = (x: number) => {
  "worklet";
  return Math.min(1, Math.max(0, x));
};
const win = (x: number, from: number, to: number) => {
  "worklet";
  return Math.min(1, Math.max(0, (x - from) / (to - from)));
};
/** Çıkış eğrileri (karşılaştırma): başı ve sonu yumuşak, ani başlangıç/bitiş yok. */
export const EXIT_EASINGS = ["Cubic", "Sine", "Quint"];
const inOut = (id: number, x: number) => {
  "worklet";
  if (id === 1) return -(Math.cos(Math.PI * x) - 1) / 2;
  if (id === 2) return x < 0.5 ? 16 * x ** 5 : 1 - (-2 * x + 2) ** 5 / 2;
  return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
};

/** Her harf için dalga: yazı rengi → yeşil → yazı rengi; tepe noktası kısa süre tam yeşilde kalır. */
const WAVE_START = 200;
const WAVE_STEP = 22;
const WAVE_WIDTH = 170;

function Letter({
  ch,
  index,
  clock,
  color,
  wave,
}: {
  ch: string;
  index: number;
  clock: SharedValue<number>;
  color: string;
  wave: string;
}) {
  const style = useAnimatedStyle(() => {
    const t = clock.value;
    const p = seg(t, 110 + index * 18, 220, outCubic);
    const w = clamp01((t - (WAVE_START + index * WAVE_STEP)) / WAVE_WIDTH);
    const bump = Math.min(1, Math.sin(Math.PI * w) * 1.3);
    return {
      opacity: p,
      transform: [{ translateY: (1 - p) * 10 }],
      color: interpolateColor(bump, [0, 1], [color, wave]),
    };
  });
  return <Animated.Text style={[styles.word, { color }, style]}>{ch}</Animated.Text>;
}

export function Intro({
  variant,
  slow = 1,
  exitMs = 600,
  ease = 1,
  ready,
  onShown,
  onDone,
}: {
  variant: IntroVariant;
  /** Geliştirme: süre çarpanı (yavaş çekim); üretimde her zaman 1. */
  slow?: number;
  /** Çıkış süresi (ms) ve eğri numarası (`EXIT_EASINGS`). */
  exitMs?: number;
  ease?: number;
  /** Uygulama içeriği hazır: bundan önce intro çıkmaz. */
  ready: boolean;
  /** İlk kare yerleşti: yerel açılış ekranı kaldırılabilir. */
  onShown: () => void;
  onDone: () => void;
}) {
  const { colors, isDark } = useTheme();
  const reduce = useReducedMotion();
  const config =
    INTRO_VARIANTS.find((item) => item.id === variant) ?? (INTRO_VARIANTS[0] as Config);
  const clock = useSharedValue(0);
  const exit = useSharedValue(0);
  const started = useRef(false);
  const [settled, setSettled] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const wordRef = useRef<ViewNode>(null);
  // Yazı kipi: 0 referans (logoyla birlikte süzülür), 1 başlığa iner, 2 ölçülemedi → düz solma.
  const wordMode = useSharedValue(0);
  const wordFly = useSharedValue({ dx: 0, dy: 0, s: 1 });

  const callbacks = useRef({ onShown, onDone });
  callbacks.current = { onShown, onDone };
  const finish = useCallback(() => callbacks.current.onDone(), []);

  // Hareketi azalt açıkken intro hiç oynamaz; uygulama doğrudan açılır.
  useEffect(() => {
    if (reduce) callbacks.current.onDone();
  }, [reduce]);

  // Başlığa inecek gerçek başlık (ve sıralı geçişte ana ekran logosu) intro sürerken gizli;
  // intro bitince/kalkınca her zaman görünür.
  useEffect(() => {
    if (config.toTitle) anchorOpacity.title.value = 0;
    if (variant === "sequence") anchorOpacity.mark.value = 0;
    return () => {
      anchorOpacity.title.value = 1;
      anchorOpacity.mark.value = 1;
    };
  }, [config.toTitle, variant]);

  function begin() {
    if (started.current || reduce) return;
    started.current = true;
    callbacks.current.onShown();
    clock.value = withTiming(
      config.enterMs,
      { duration: config.enterMs * slow, easing: Easing.linear },
      (done) => {
        if (done) scheduleOnRN(setSettled, true);
      },
    );
  }

  /** Gerçek başlığın GÜNCEL konum/boyutunu ölçer; ölçülemezse yazı düz solar. */
  const prepare = useCallback(async () => {
    if (!config.toTitle) return;
    // Uygulama hazır olduğunda yerleşim bir kare içinde oturur.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const [word, title] = await Promise.all([measureNode(wordRef), measureAnchor("title")]);
    if (word && title) {
      wordFly.value = {
        dx: title.x + title.width / 2 - (word.x + word.width / 2),
        dy: title.y + title.height / 2 - (word.y + word.height / 2),
        // Genişliğe göre ölçek: iniş anında gerçek başlıkla piksel piksel örtüşür.
        s: title.width / word.width,
      };
      wordMode.value = 1;
    } else {
      wordMode.value = 2;
      anchorOpacity.title.value = 1;
    }
  }, [config.toTitle, wordFly, wordMode]);

  useEffect(() => {
    if (reduce || !settled || !ready) return;
    let cancelled = false;
    setLeaving(true);
    void prepare().then(() => {
      if (cancelled) return;
      // Çizgisel ilerleme; eğriler öğe bazında (aşağıda) uygulanır, böylece zamanlamalar uyumlu kalır.
      exit.value = withTiming(1, { duration: exitMs * slow, easing: Easing.linear }, (done) => {
        if (done) scheduleOnRN(finish);
      });
    });
    return () => {
      cancelled = true;
    };
  }, [reduce, settled, ready, slow, exit, finish, exitMs, prepare]);

  // İniş: uçan yazı gerçek başlıkla örtüştüğü anda gerçek başlık görünür olur.
  // Sıralı geçişte ana ekran logosu, intro logosu tamamen kaybolduktan sonra (sona doğru) belirir.
  useAnimatedReaction(
    () => exit.value,
    (x) => {
      if (x > 0.97 && wordMode.value === 1) anchorOpacity.title.value = 1;
      if (variant === "sequence") anchorOpacity.mark.value = inOut(ease, win(x, 0.6, 1));
    },
  );

  // Çıkış koreografisi (x: 0..1 çizgisel ilerleme).
  // Yazı doğrudan yukarı, gerçek başlığa uçar; yolu logonun üstünden geçtiği için logo yazı
  // yola çıkmadan önce (ilk %42) çözülür. Karşılama metni/ana ekran logosu, yazı o bölgeden
  // geçtikten sonra (≥%45) belirir; böylece yazı hiçbir öğeyle üst üste binmez.
  const background = useAnimatedStyle(() => {
    const x = exit.value;
    if (variant === "float") return { opacity: 1 - inOut(ease, win(x, 0.25, 1)) };
    if (variant === "sequence") return { opacity: 1 - inOut(ease, win(x, 0.45, 0.9)) };
    return { opacity: 1 - inOut(ease, win(x, 0.5, 1)) };
  });
  // Yalnız referansta tüm grup birlikte hafifçe süzülür.
  const group = useAnimatedStyle(() => {
    if (variant === "float") return { transform: [{ translateY: -18 * inOut(1, exit.value) }] };
    return {};
  });
  const markFade = useAnimatedStyle(() => {
    const x = exit.value;
    if (variant === "float") return { opacity: 1 - inOut(ease, win(x, 0.25, 1)) };
    const f = inOut(ease, win(x, 0, variant === "sequence" ? 0.38 : 0.42));
    // B: kendi merkezinde hafifçe küçülür (konum değişmez); A ve C: ölçek sabit.
    return { opacity: 1 - f, transform: [{ scale: variant === "shrink" ? 1 - 0.14 * f : 1 }] };
  });
  const wordMotion = useAnimatedStyle(() => {
    const x = exit.value;
    if (wordMode.value === 1) {
      const f = inOut(ease, win(x, 0.25, 1));
      const t = wordFly.value;
      return {
        opacity: x >= 1 ? 0 : 1,
        transform: [
          { translateX: t.dx * f },
          { translateY: t.dy * f },
          { scale: 1 + (t.s - 1) * f },
        ],
      };
    }
    // Referans ya da ölçülemeyen hedef: yazı çözülür.
    return { opacity: 1 - inOut(ease, win(x, 0, 0.5)) };
  });
  const markImage = useAnimatedStyle(() => {
    const t = clock.value;
    const pop = seg(t, 0, 360, outBack);
    return { opacity: seg(t, 0, 140, outCubic), transform: [{ scale: 0.75 + 0.25 * pop }] };
  });

  if (reduce) return null;
  return (
    <View
      style={[StyleSheet.absoluteFill, { pointerEvents: leaving ? "none" : "auto" }]}
      onLayout={begin}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.paper }, background]}
      />
      <Animated.View style={[styles.center, group]}>
        <Animated.View style={markFade}>
          <Animated.Image
            source={require("../../assets/splash.png")}
            style={[styles.mark, markImage]}
            accessible={false}
          />
        </Animated.View>
        <Animated.View style={wordMotion}>
          <View ref={wordRef} collapsable={false} style={styles.letters}>
            {[...WORD].map((ch, index) => (
              <Letter
                // biome-ignore lint/suspicious/noArrayIndexKey: sabit, sıralı harfler
                key={index}
                ch={ch}
                index={index}
                clock={clock}
                color={colors.ink}
                wave={isDark ? colors.brand : WAVE_LIGHT}
              />
            ))}
          </View>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 18 },
  mark: { width: MARK_SIZE, height: MARK_SIZE },
  letters: { flexDirection: "row" },
  // Başlıkla aynı yazı metrikleri (ek aralık/satır yüksekliği yok): iniş anında piksel piksel örtüşür.
  word: { fontFamily: fonts.semibold, fontSize: 30 },
});
