/** Yalnız ilk açılışta gösterilen tanıtım (karar 0350). */

import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AGE_NOTICE } from "../lib/age";
import { Button, T } from "./base";
import { useTheme } from "./theme";

const POINTS = [
  ["search-outline", "Yazarak, konuşarak, fotoğrafla ya da bağlantıyla ara."],
  ["git-compare-outline", "Aynı ve benzer ürünleri farklı mağazalarda karşılaştır."],
  ["bookmarks-outline", "Beğendiklerini kaydet, sohbetlerine web'den de devam et."],
] as const;

export function Welcome({ onDone }: { onDone: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ backgroundColor: colors.paper }}
      contentContainerStyle={[
        styles.body,
        { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 16 },
      ]}
    >
      <View style={styles.middle}>
        <Image source={require("../../assets/mark.png")} style={styles.mark} accessible={false} />
        <T variant="title" accessibilityRole="header" style={styles.center}>
          ManiCepte'ye hoş geldin
        </T>
        <View style={styles.points}>
          {POINTS.map(([icon, label]) => (
            <View key={icon} style={styles.point}>
              <View style={[styles.badge, { backgroundColor: colors.brand }]}>
                <Ionicons name={icon} size={21} color={colors.onBrand} />
              </View>
              <T style={styles.label}>{label}</T>
            </View>
          ))}
        </View>
      </View>
      <T variant="small" tone="muted" style={styles.center}>
        {AGE_NOTICE}
      </T>
      <Button label="Başla" kind="brand" onPress={onDone} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 1, paddingHorizontal: 24, gap: 24 },
  middle: { flex: 1, justifyContent: "center", gap: 28 },
  mark: { width: 84, height: 84, alignSelf: "center" },
  center: { textAlign: "center" },
  points: { gap: 18 },
  point: { flexDirection: "row", alignItems: "center", gap: 14 },
  badge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  label: { flex: 1 },
});
