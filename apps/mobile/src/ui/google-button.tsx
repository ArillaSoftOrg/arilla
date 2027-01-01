// Yalnız 500 ağırlığı: paket kökünden almak bütün Google Sans dosyalarını pakete koyar.
import { GoogleSans_500Medium } from "@expo-google-fonts/google-sans/500Medium";
import { useFonts } from "expo-font";
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, Text } from "react-native";
import { useTheme } from "./theme";

/**
 * Google marka sabitleri (developers.google.com/identity/branding-guidelines, karar 0401): tema
 * rengi değildir, değiştirilmez. G, resmi `signin-assets` paketindeki PNG'nin logo alanıdır;
 * zemini düğme dolgusuyla aynıdır.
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

/** 40 pt'lik resmi ölçüler, Apple düğmesinin 48 pt yüksekliğine oran korunarak büyütülür. */
const SCALE = 1.2;
const LOGO = 20 * SCALE;
const FONT = 14 * SCALE;
const LINE = 20 * SCALE;
const SIDE = (Platform.OS === "ios" ? 16 : 12) * SCALE;
const GAP = (Platform.OS === "ios" ? 12 : 10) * SCALE;

export function GoogleButton({ onPress, busy }: { onPress: () => void; busy?: boolean }) {
  const { isDark } = useTheme();
  // Google Sans yalnız bu düğmede; uygulamanın yazı tipi değişmez.
  const [loaded] = useFonts({ GoogleSans_500Medium });
  const brand = GOOGLE[isDark ? "dark" : "light"];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Google ile devam et"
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
          <Text
            style={[
              styles.label,
              { color: brand.text },
              loaded && { fontFamily: "GoogleSans_500Medium" },
            ]}
          >
            Google ile devam et
          </Text>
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
    gap: GAP,
    paddingHorizontal: SIDE,
    paddingVertical: 11,
  },
  logo: { width: LOGO, height: LOGO },
  label: { fontSize: FONT, lineHeight: LINE, flexShrink: 1, textAlign: "center" },
});
