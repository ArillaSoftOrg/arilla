/** Sade tanıtım tasarımı: ortak parçalar (ürün fotoğrafı, alt çizgili sekmeler, ölçüler). */
import { Image, type ImageSource } from "expo-image";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { fonts, useTheme } from "../../theme";

/** Küçük ekranlarda (yükseklik < 720) daha sıkı yerleşim. */
export function useCompact() {
  return useWindowDimensions().height < 720;
}

/** Sahne içindeki ana ürün görselinin kenarı. */
export function useHeroSize(factor = 1) {
  const { width, height } = useWindowDimensions();
  const base = Math.min(width - 112, Math.max(150, height * 0.27));
  return Math.round(base * factor);
}

/**
 * Editoryal ürün fotoğrafı: çerçevesiz, yumuşak köşeli kare kırpma. Fotoğraflar uzun (900×1599) ve ürün
 * alt bölümde durduğu için kırpma alta hizalanır.
 */
export function Photo({
  source,
  size,
  radius = 26,
  py = 0.95,
  px = 0.5,
  zoom = 1,
}: {
  source: ImageSource;
  size: number;
  radius?: number;
  py?: number;
  px?: number;
  zoom?: number;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        overflow: "hidden",
        backgroundColor: colors.surface,
      }}
    >
      <Image
        source={source}
        contentFit="cover"
        contentPosition={{ top: `${py * 100}%`, left: `${px * 100}%` }}
        style={{ width: "100%", height: "100%", transform: [{ scale: zoom }] }}
        accessible={false}
      />
    </View>
  );
}

/** Üstte alt çizgili sekmeler (Dupe'deki "Dupe / Explore" gibi, kutusuz). */
export function Tabs<T extends string>({
  items,
  active,
  onPress,
}: {
  items: readonly (readonly [T, string])[];
  active: T | null;
  onPress: (id: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.tabs}>
      {items.map(([id, label]) => {
        const on = active === id;
        return (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onPress(id)}
            hitSlop={8}
            style={styles.tab}
          >
            <Text
              style={{
                fontFamily: on ? fonts.semibold : fonts.regular,
                fontSize: 15,
                color: on ? colors.ink : colors.inkMuted,
              }}
            >
              {label}
            </Text>
            <View
              style={[styles.underline, { backgroundColor: on ? colors.ink : "transparent" }]}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

export const styles = StyleSheet.create({
  tabs: { flexDirection: "row", justifyContent: "center", gap: 26 },
  tab: { alignItems: "center", paddingVertical: 6, gap: 4 },
  underline: { height: 2, width: "100%", borderRadius: 1 },
});
