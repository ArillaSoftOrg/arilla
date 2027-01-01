import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, Text } from "react-native";
import { fonts, useTheme } from "./theme";

/**
 * Google marka sabitleri (developers.google.com/identity/branding-guidelines): tema rengi değildir,
 * değiştirilmez. G, resmi `signin-assets` paketindeki PNG'nin 20×20 logo alanıdır; zemini düğme
 * dolgusuyla aynıdır.
 */
const GOOGLE = {
  light: {
    fill: "#ffffff",
    stroke: "#747775",
    text: "#1f1f1f",
    logo: require("../../assets/brand/google-g-light.png"),
  },
  dark: {
    fill: "#131314",
    stroke: "#8e918f",
    text: "#e3e3e3",
    logo: require("../../assets/brand/google-g-dark.png"),
  },
} as const;

export function GoogleButton({ onPress, busy }: { onPress: () => void; busy?: boolean }) {
  const { isDark } = useTheme();
  const brand = GOOGLE[isDark ? "dark" : "light"];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: brand.fill, borderColor: brand.stroke, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={brand.text} />
      ) : (
        <>
          <Image source={brand.logo} style={styles.logo} />
          <Text style={[styles.label, { color: brand.text }]}>Google ile devam et</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Platform.OS === "ios" ? 12 : 10,
    paddingHorizontal: Platform.OS === "ios" ? 16 : 12,
    paddingVertical: 12,
  },
  logo: { width: 20, height: 20 },
  label: {
    fontFamily: fonts.medium,
    fontSize: 16,
    lineHeight: 22,
    flexShrink: 1,
    textAlign: "center",
  },
});
