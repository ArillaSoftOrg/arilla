import { Ionicons } from "@expo/vector-icons";
import { type ReactNode, useEffect } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { fonts, useTheme } from "../../theme";

/** Küçük ekranlarda (iPhone SE, 360×640 Android) yoğun yerleşim. */
export function useCompact() {
  const { height } = useWindowDimensions();
  return height < 720;
}

export function Head({ title, sub }: { title: string; sub: string }) {
  const { colors } = useTheme();
  const compact = useCompact();
  return (
    <View style={[parts.head, { paddingTop: compact ? 2 : 10 }]}>
      <Text
        accessibilityRole="header"
        style={{
          fontFamily: fonts.semibold,
          fontSize: compact ? 24 : 28,
          lineHeight: compact ? 29 : 33,
          letterSpacing: -0.4,
          color: colors.ink,
        }}
      >
        {title}
      </Text>
      <Text
        style={{
          marginTop: compact ? 5 : 8,
          fontFamily: fonts.regular,
          fontSize: compact ? 14 : 15,
          lineHeight: compact ? 19 : 21,
          color: colors.inkMuted,
          maxWidth: 330,
        }}
      >
        {sub}
      </Text>
    </View>
  );
}

/** Gerçek mesaj alanının görünümü; yalnız gösterim (yazılamaz). */
export function FakeComposer({
  text,
  placeholder = "Ne arıyorsun?",
  caret,
  pressed,
}: {
  text: string;
  placeholder?: string;
  caret?: boolean;
  pressed?: boolean;
}) {
  const { colors } = useTheme();
  const blink = useSharedValue(1);
  useEffect(() => {
    blink.value = withRepeat(
      withSequence(withTiming(0, { duration: 500 }), withTiming(1, { duration: 500 })),
      -1,
    );
  }, [blink]);
  const caretStyle = useAnimatedStyle(() => ({ opacity: blink.value }));
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        parts.composer,
        { backgroundColor: colors.surfaceRaised, borderColor: colors.lineStrong },
      ]}
    >
      <View style={parts.ci}>
        <Ionicons name="camera-outline" size={22} color={colors.inkMuted} />
      </View>
      <View style={parts.ctext}>
        <Text
          numberOfLines={1}
          style={{
            fontFamily: fonts.regular,
            fontSize: 15,
            color: text ? colors.ink : colors.inkMuted,
            flexShrink: 1,
          }}
        >
          {text || placeholder}
        </Text>
        {caret ? (
          <Animated.View style={[parts.caret, { backgroundColor: colors.ink }, caretStyle]} />
        ) : null}
      </View>
      <View style={parts.ci}>
        <Ionicons name="mic-outline" size={22} color={colors.inkMuted} />
      </View>
      <View
        style={[
          parts.send,
          { backgroundColor: colors.accent, transform: [{ scale: pressed ? 0.85 : 1 }] },
        ]}
      >
        <Ionicons name="arrow-up" size={20} color={colors.accentForeground} />
      </View>
    </View>
  );
}

/** Sohbet baloncukları. */
export function Bubble({ user, children }: { user?: boolean; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        parts.bubble,
        user
          ? { alignSelf: "flex-end", backgroundColor: colors.accent, borderBottomRightRadius: 6 }
          : { alignSelf: "flex-start", backgroundColor: colors.surface, borderBottomLeftRadius: 6 },
      ]}
    >
      {typeof children === "string" ? (
        <Text
          style={{
            fontFamily: fonts.regular,
            fontSize: 15,
            lineHeight: 21,
            color: user ? colors.accentForeground : colors.ink,
          }}
        >
          {children}
        </Text>
      ) : (
        children
      )}
    </View>
  );
}

export function Dots() {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: 4, paddingHorizontal: 14, paddingVertical: 14 }}>
      {[0, 1, 2].map((i) => (
        <Dot key={i} delay={i * 150} color={colors.inkMuted} />
      ))}
    </View>
  );
}

function Dot({ delay, color }: { delay: number; color: string }) {
  const v = useSharedValue(0);
  useEffect(() => {
    const t = setTimeout(() => {
      v.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 300, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: 700 }),
        ),
        -1,
      );
    }, delay);
    return () => clearTimeout(t);
  }, [delay, v]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.3 + 0.7 * v.value,
    transform: [{ translateY: -4 * v.value }],
  }));
  return <Animated.View style={[parts.dot, { backgroundColor: color }, style]} />;
}

/** Dönen küçük yükleniyor göstergesi. */
export function Spin({ size = 16 }: { size?: number }) {
  const { colors } = useTheme();
  const r = useSharedValue(0);
  useEffect(() => {
    r.value = withRepeat(withTiming(360, { duration: 800, easing: Easing.linear }), -1);
  }, [r]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${r.value}deg` }] }));
  return (
    <Animated.View
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: 2,
          borderColor: colors.lineStrong,
          borderTopColor: colors.ink,
        },
        style,
      ]}
    />
  );
}

export function TickDot({ size = 18 }: { size?: number }) {
  const { colors } = useTheme();
  const s = useSharedValue(0);
  useEffect(() => {
    s.value = withTiming(1, { duration: 350, easing: Easing.out(Easing.back(2)) });
  }, [s]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <Animated.View
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: colors.save,
          alignItems: "center",
          justifyContent: "center",
        },
        style,
      ]}
    >
      <Ionicons name="checkmark" size={size - 6} color={colors.onSave} />
    </Animated.View>
  );
}

export const parts = StyleSheet.create({
  head: { paddingHorizontal: 24 },
  composer: {
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 10,
    paddingRight: 8,
    gap: 4,
  },
  ci: { width: 32, alignItems: "center" },
  ctext: { flex: 1, flexDirection: "row", alignItems: "center" },
  caret: { width: 1.5, height: 18, marginLeft: 1 },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  bubble: { maxWidth: "86%", paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
});
