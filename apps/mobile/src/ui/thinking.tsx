import { Image } from "expo-image";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { T } from "./base";

const HALF = 1200;

/** Web'deki `ChatPendingRow`: salınan robot kafası, süren iş ve biten adımlar. */
export function ThinkingRow({ label, done = [] }: { label: string; done?: string[] }) {
  const sway = useSharedValue(0);
  useEffect(() => {
    const step = { duration: HALF, reduceMotion: ReduceMotion.System };
    sway.value = withRepeat(withSequence(withTiming(1, step), withTiming(0, step)), -1);
  }, [sway]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: -sway.value }, { rotate: `${sway.value * 2 - 1}deg` }],
  }));
  return (
    <View style={styles.root} accessibilityLiveRegion="polite">
      {done.map((step) => (
        <T key={step} variant="small" tone="muted">
          ✓ {step}
        </T>
      ))}
      <View style={styles.row}>
        <Animated.View style={style}>
          <Image
            source={require("../../assets/robot-chat-head.png")}
            style={styles.mascot}
            contentFit="contain"
            accessible={false}
          />
        </Animated.View>
        <T variant="small" tone="secondary" style={styles.label}>
          {label}
        </T>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  mascot: { width: 32, height: 32 },
  label: { flexShrink: 1 },
});
