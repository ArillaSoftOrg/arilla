/** Tanıtım (onboarding) yapı taşları: betik çalıştırıcı, belirme, yazma, sayma, temsili veri. */
import { Image, type ImageSource } from "expo-image";
import { type ReactNode, useEffect, useRef } from "react";
import { type StyleProp, StyleSheet, Text, View, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { fonts, useTheme } from "../../theme";

/* ---------------- Temsili veri (gerçek katalog verisi değildir) ---------------- */

export type Perfume = {
  id: string;
  name: string;
  short: string;
  image: ImageSource;
  price: number;
  stores: [string, number][];
  notes: string;
};

export const PERF: Perfume[] = [
  {
    id: "incir",
    name: "İncir Bahçesi EDT 50 ml",
    short: "İncir Bahçesi",
    image: require("../../../../assets/onboarding/parfum-incir.webp"),
    price: 1890,
    stores: [
      ["Mağaza A", 1890],
      ["Mağaza B", 1940],
      ["Mağaza C", 2050],
    ],
    notes: "İncir, yeşil yaprak",
  },
  {
    id: "amber",
    name: "Amber Zambak EDP 50 ml",
    short: "Amber Zambak",
    image: require("../../../../assets/onboarding/parfum-amber-zambak.webp"),
    price: 2450,
    stores: [
      ["Mağaza A", 2450],
      ["Mağaza B", 2520],
      ["Mağaza C", 2590],
    ],
    notes: "Zambak, amber",
  },
  {
    id: "yesil",
    name: "Yeşil Altın EDP 50 ml",
    short: "Yeşil Altın",
    image: require("../../../../assets/onboarding/parfum-yesil-altin.webp"),
    price: 2190,
    stores: [
      ["Mağaza A", 2190],
      ["Mağaza B", 2240],
      ["Mağaza C", 2300],
    ],
    notes: "Yeşil çay, misk",
  },
];
export const BAG: ImageSource = require("../../../../assets/onboarding/moda-siyah-canta.webp");

export const tl = (n: number) => `${Math.round(n).toLocaleString("tr-TR")} TL`;

/* ---------------- Betik çalıştırıcı ---------------- */

const CANCEL = Symbol("cancel");
export type Script = { wait: (ms: number) => Promise<void>; alive: () => boolean };

/** Hareketi azalt açıkken beklemeler kısalır; animasyonlar yine de sona erer. */
export function useScript(fn: (s: Script) => Promise<void>, deps: unknown[]) {
  const reduce = useReducedMotion();
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });
  useEffect(() => {
    let dead = false;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const script: Script = {
      alive: () => !dead,
      wait: (ms) =>
        new Promise<void>((resolve, reject) => {
          const timer = setTimeout(
            () => {
              timers.delete(timer);
              if (dead) reject(CANCEL);
              else resolve();
            },
            reduce ? Math.min(ms, 60) : ms,
          );
          timers.add(timer);
        }),
    };
    fnRef.current(script).catch((error) => {
      if (error !== CANCEL) console.warn(error);
    });
    return () => {
      dead = true;
      for (const timer of timers) clearTimeout(timer);
    };
  }, [reduce, ...deps]);
}

/** Harf harf yazar (saniyede `cps` karakter). */
export async function typeInto(
  s: Script,
  set: (text: string) => void,
  text: string,
  cps = 30,
): Promise<void> {
  for (let i = 1; i <= text.length; i++) {
    set(text.slice(0, i));
    await s.wait(1000 / cps);
  }
}

/** `from` değerinden `to` değerine 20 adımda sayar. */
export async function countTo(
  s: Script,
  set: (value: number) => void,
  from: number,
  to: number,
  ms = 900,
): Promise<void> {
  const steps = 20;
  for (let i = 1; i <= steps; i++) {
    set(from + (to - from) * (i / steps));
    await s.wait(ms / steps);
  }
}

/* ---------------- Belirme ---------------- */

/** Yer kaplar; `show` olunca yukarı kayarak ve büyüyerek belirir (prototipteki `.pop`). */
export function Pop({
  show = true,
  style,
  children,
}: {
  show?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(show ? 1 : 0, { duration: 450, easing: Easing.out(Easing.cubic) });
  }, [show, p]);
  const anim = useAnimatedStyle(() => ({
    opacity: p.value,
    transform: [{ translateY: (1 - p.value) * 10 }, { scale: 0.97 + 0.03 * p.value }],
  }));
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}

/* ---------------- Ortak görünüm ---------------- */

export function Card({ style, children }: { style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        { backgroundColor: colors.surfaceRaised, borderColor: colors.line, borderWidth: 1 },
        { borderRadius: 16 },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Tag({
  label,
  brand,
  style,
}: {
  label: string;
  brand?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        kit.tag,
        brand
          ? { backgroundColor: colors.brand, borderColor: "transparent" }
          : { backgroundColor: colors.surfaceRaised, borderColor: colors.lineStrong },
        style,
      ]}
    >
      <Text
        style={{
          fontFamily: brand ? fonts.medium : fonts.regular,
          fontSize: 13,
          color: brand ? colors.onBrand : colors.ink,
        }}
      >
        {label}
      </Text>
    </View>
  );
}

/** Görselin bir bölgesini yakınlaştırır (prototipteki `background-size` + `position`). */
export function Crop({
  source,
  width,
  height,
  zoom = 1.7,
  y = 0.93,
  x = 0.5,
  radius = 12,
}: {
  source: ImageSource;
  width: number;
  height: number;
  zoom?: number;
  y?: number;
  x?: number;
  radius?: number;
}) {
  const w = width * zoom;
  const h = height * zoom;
  return (
    <View style={{ width, height, overflow: "hidden", borderRadius: radius }}>
      <Image
        source={source}
        contentFit="cover"
        style={{
          position: "absolute",
          width: w,
          height: h,
          left: -(w - width) * x,
          top: -(h - height) * y,
        }}
      />
    </View>
  );
}

export const kit = StyleSheet.create({
  tag: {
    alignSelf: "flex-start",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
});
