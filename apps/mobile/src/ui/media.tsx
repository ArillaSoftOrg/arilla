import { Image, type ImageProps } from "expo-image";
import { type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";
import { useTheme } from "./theme";

/**
 * Ürün fotoğrafı, web'deki mat yüzeyle (karar 0347): `multiply` beyaz fotoğraf zeminini karo
 * zeminine eritir; koyu temada parlak beyaz kutu kalmaz, fotoğrafa filtre uygulanmaz.
 */
export function ProductImage({
  style,
  ...image
}: Omit<ImageProps, "style"> & { style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.frame, style, { backgroundColor: colors.mediaMat }]}>
      <View style={styles.blend}>
        <Image contentFit="contain" {...image} style={styles.blend} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: "hidden", isolation: "isolate" },
  blend: { flex: 1, mixBlendMode: "multiply" },
});
