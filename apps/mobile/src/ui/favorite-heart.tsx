import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef } from "react";
import { Pressable, StyleSheet } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useTheme } from "./theme";

/**
 * Favori kalbi. Dolu/boş kalp üst üste durur ve yumuşakça çapraz geçer (220 ms).
 * Eklenince küçük, akıcı bir büyüme (1 → 1.28 → yay ile 1); çıkarılınca hafif bir "soluma" (0.9 → 1).
 * Hareketi azalt açıkken ölçek hareketi yoktur, geçiş anidir. Ses/haptik burada DEĞİL, işlem başarılı
 * olunca çağıran tarafta (`feedback.ts`) tetiklenir; bu bileşen yalnız görseli yönetir.
 */
export function FavoriteHeart({
  saved,
  onPress,
  size = 28,
  label,
  tone,
}: {
  saved: boolean;
  onPress: () => void;
  size?: number;
  label: string;
  /** Kart üstünde nötr dolu kalp (karar 0399); ürün sayfasında kırmızı. */
  tone?: "neutral";
}) {
  const { colors } = useTheme();
  const reduce = useReducedMotion();
  const fill = useSharedValue(saved ? 1 : 0);
  const scale = useSharedValue(1);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    fill.value = withTiming(saved ? 1 : 0, {
      duration: reduce ? 0 : 220,
      easing: Easing.inOut(Easing.quad),
    });
    if (reduce) return;
    scale.value = saved
      ? withSequence(
          withTiming(1.28, { duration: 120, easing: Easing.out(Easing.cubic) }),
          withSpring(1, { damping: 11, stiffness: 260 }),
        )
      : withSequence(
          withTiming(0.9, { duration: 90, easing: Easing.out(Easing.quad) }),
          withTiming(1, { duration: 180, easing: Easing.out(Easing.quad) }),
        );
  }, [saved, reduce, fill, scale]);

  const wrap = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const filled = useAnimatedStyle(() => ({ opacity: fill.value }));
  const outline = useAnimatedStyle(() => ({ opacity: 1 - fill.value }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: saved }}
      onPress={onPress}
      hitSlop={8}
      style={styles.touch}
    >
      <Animated.View style={[styles.icon, { width: size, height: size }, wrap]}>
        <Animated.View style={[StyleSheet.absoluteFill, outline]}>
          <Ionicons name="heart-outline" size={size} color={colors.ink} />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, filled]}>
          <Ionicons
            name="heart"
            size={size}
            color={tone === "neutral" ? colors.ink : colors.alert}
          />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  touch: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  icon: { alignItems: "center", justifyContent: "center" },
});
