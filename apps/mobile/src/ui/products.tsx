import type { MobileProduct } from "@contract";
import { Image } from "expo-image";
import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { T } from "./base";
import { useTheme } from "./theme";

export function ProductCard({ product, wide }: { product: MobileProduct; wide?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${product.title}, ${product.price}, ${product.meta}`}
      onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: product.slug } })}
      style={[
        styles.card,
        wide ? styles.wide : styles.narrow,
        { backgroundColor: colors.surfaceRaised, borderColor: colors.line },
      ]}
    >
      <Image
        source={product.imageUrl ? { uri: product.imageUrl } : null}
        style={[styles.image, { backgroundColor: colors.tintMist }]}
        contentFit="contain"
        accessible={false}
      />
      <View style={styles.body}>
        {product.brand ? (
          <T variant="small" tone="muted" numberOfLines={1}>
            {product.brand}
          </T>
        ) : null}
        <T variant="small" numberOfLines={2}>
          {product.title}
        </T>
        <T variant="strong">{product.price}</T>
        <T variant="small" tone="muted" numberOfLines={1}>
          {[product.source, product.meta].filter(Boolean).join(" · ")}
        </T>
      </View>
    </Pressable>
  );
}

export function ProductRail({ products }: { products: MobileProduct[] }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.rail}
    >
      {products.map((product) => (
        <ProductCard key={product.productId} product={product} />
      ))}
    </ScrollView>
  );
}

export function ProductGrid({ products }: { products: MobileProduct[] }) {
  return (
    <View style={styles.grid}>
      {products.map((product) => (
        <ProductCard key={product.productId} product={product} wide />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, overflow: "hidden" },
  narrow: { width: 168 },
  wide: { width: "48%" },
  image: { width: "100%", aspectRatio: 1 },
  body: { padding: 10, gap: 2 },
  rail: { gap: 10 },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 },
});
