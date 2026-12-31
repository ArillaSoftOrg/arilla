import type { MobileProduct } from "@contract";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { type ReactNode, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { T } from "./base";
import { keepScroll } from "./disclosure";
import { ProductImage } from "./media";
import { useTheme } from "./theme";
import { useTypeScale } from "./type-scale";

export function ProductCard({
  product,
  narrow,
  fill,
}: {
  product: MobileProduct;
  narrow?: boolean;
  /** Genişliği saran hücre belirler. */
  fill?: boolean;
}) {
  const { colors } = useTheme();
  const { large, fontScale, width } = useTypeScale();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${product.title}, ${product.price}, ${product.meta}`}
      onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: product.slug } })}
      style={[
        styles.card,
        narrow ? styles.narrow : fill ? null : large ? styles.full : styles.wide,
        // Şeritte kart yazıyla genişler; sonraki kartın kenarı yine görünür.
        narrow && large ? { width: Math.min(styles.narrow.width * fontScale, width * 0.8) } : null,
        { backgroundColor: colors.surfaceRaised, borderColor: colors.line },
      ]}
    >
      <ProductImage
        source={product.imageUrl ? { uri: product.imageUrl } : null}
        style={styles.image}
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
        {/* Tutar ile para birimi ayrı satıra düşmez. */}
        <T variant="strong">{product.price.replace(/ /g, "\u00a0")}</T>
        <T variant="small" tone="muted" numberOfLines={1}>
          {[product.source, product.meta].filter(Boolean).join(" · ")}
        </T>
      </View>
    </Pressable>
  );
}

/** Ürün sayfasındaki benzer ürün şeridi (sohbet ızgara kullanır). */
export function ProductRail({ products }: { products: MobileProduct[] }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.rail}
    >
      {products.map((product) => (
        <ProductCard key={product.productId} product={product} narrow />
      ))}
    </ScrollView>
  );
}

export function ProductGrid({
  products,
  action,
}: {
  products: MobileProduct[];
  /** Kartın altına ürün başına ek eylem. */
  action?: (product: MobileProduct) => ReactNode;
}) {
  const { large } = useTypeScale();
  return (
    <View style={styles.grid}>
      {products.map((product) =>
        action ? (
          <View key={product.productId} style={[styles.cell, large && styles.full]}>
            <ProductCard product={product} fill />
            {action(product)}
          </View>
        ) : (
          <ProductCard key={product.productId} product={product} />
        ),
      )}
    </View>
  );
}

/** Telefonda tamamen görünen kart sayısı (web `PREVIEW_VISIBLE_COUNT_MOBILE`, karar 0300). */
const PREVIEW_VISIBLE = 6;
/** Sonraki kartların görünen üst bölümü (px). */
const PEEK = 130;

/** Web'deki sonuç önizlemesi (karar 0282): ilk kartlar, solan devam ve "Tüm N sonucu gör". */
export function ProductPreview({ products }: { products: MobileProduct[] }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  if (open || products.length <= PREVIEW_VISIBLE) return <ProductGrid products={products} />;
  return (
    <View>
      <ProductGrid products={products.slice(0, PREVIEW_VISIBLE)} />
      <View style={styles.peek} importantForAccessibility="no-hide-descendants" aria-hidden>
        <View pointerEvents="none">
          <ProductGrid products={products.slice(PREVIEW_VISIBLE, PREVIEW_VISIBLE + 2)} />
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.fade,
            // Sayfa zeminine pürüzsüz solma (RN yerleşik degrade; ek kütüphane yok).
            {
              experimental_backgroundImage: `linear-gradient(to bottom, ${colors.paper}00, ${colors.paper} 92%)`,
            },
          ]}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          keepScroll.next = true;
          setOpen(true);
        }}
        style={[
          styles.showAll,
          { backgroundColor: colors.surfaceRaised, borderColor: colors.lineStrong },
        ]}
      >
        <T variant="strong">Tüm {products.length.toLocaleString("tr-TR")} sonucu gör</T>
        <Ionicons name="chevron-down" size={16} color={colors.ink} />
      </Pressable>
    </View>
  );
}

/** Web'deki kompakt önizleme (karar 0291): 4×2 küçük görsel, "+N"; dokununca tam ızgara açılır. */
const TILES = 8;
const COLUMNS = 4;

export function ProductCompact({ products }: { products: MobileProduct[] }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const count = products.length.toLocaleString("tr-TR");
  const expand = () => {
    keepScroll.next = true;
    setOpen(true);
  };
  if (open) {
    return (
      <View style={styles.gap}>
        <ProductGrid products={products} />
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            keepScroll.next = true;
            setOpen(false);
          }}
          style={styles.link}
        >
          <T variant="small">Sonuçları küçült</T>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={styles.gap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${count} ürünün tüm sonuçlarını görüntüle`}
        onPress={expand}
        style={styles.tiles}
      >
        {/* Satır + `flex`: yüzde genişlik ile en-boy oranı Android'de yer ayırıp çizmiyordu. */}
        {[0, COLUMNS].map((start) => (
          <View key={start} style={styles.tileRow}>
            {Array.from({ length: COLUMNS }, (_, column) => {
              const index = start + column;
              const product = products[index];
              if (!product) return <View key={index} style={styles.flex} />;
              return (
                <View key={product.productId} style={styles.tile}>
                  <ProductImage
                    source={product.imageUrl ? { uri: product.imageUrl } : null}
                    style={styles.fill}
                    accessible={false}
                  />
                  {index === TILES - 1 && products.length > TILES ? (
                    <View style={[styles.fill, styles.more, { backgroundColor: colors.scrim }]}>
                      <T variant="strong" style={{ color: colors.onMedia }}>
                        +{(products.length - (TILES - 1)).toLocaleString("tr-TR")}
                      </T>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ))}
      </Pressable>
      <Pressable accessibilityRole="button" onPress={expand} style={styles.link}>
        <T variant="small">Tüm {count} ürünü görüntüle</T>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 8 },
  fill: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  peek: { height: PEEK, overflow: "hidden", marginTop: 12 },
  fade: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  showAll: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    marginTop: -52,
    paddingHorizontal: 18,
    borderRadius: 22,
    borderWidth: 1,
  },
  link: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center" },
  flex: { flex: 1 },
  tiles: { gap: 7 },
  tileRow: { flexDirection: "row", gap: 7 },
  tile: { flex: 1, aspectRatio: 1, borderRadius: 13, overflow: "hidden" },
  more: { alignItems: "center", justifyContent: "center" },
  card: { borderWidth: 1, borderRadius: 14, overflow: "hidden" },
  narrow: { width: 168 },
  wide: { width: "48%" },
  full: { width: "100%" },
  cell: { width: "48%", gap: 4 },
  rail: { gap: 10 },
  image: { width: "100%", aspectRatio: 1 },
  body: { padding: 10, gap: 2 },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 },
});
