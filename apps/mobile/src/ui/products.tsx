import type { MobileProduct } from "@contract";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { type ReactNode, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { cardBrand, cardSellerLines } from "../lib/card-brand";
import { useSaved } from "../lib/saved";
import { T } from "./base";
import { keepScroll } from "./disclosure";
import { FavoriteHeart } from "./favorite-heart";
import { ProductImage } from "./media";
import { fonts, useTheme } from "./theme";
import { useTypeScale } from "./type-scale";

/** Ortak ürün kartı "Sade Raf" (karar 0399, 0400): kutu yok; görsel, marka, ad, fiyat, mağaza. */
export function ProductCard({
  product,
  narrow,
  fill,
  heart = true,
}: {
  product: MobileProduct;
  narrow?: boolean;
  /** Genişliği saran hücre belirler. */
  fill?: boolean;
  /** Kütüphane kendi "kaldır" kalbini bindirdiğinde kapatılır. */
  heart?: boolean;
}) {
  const { colors } = useTheme();
  const { large, fontScale, width } = useTypeScale();
  const brand = cardBrand(product.brand);
  const [seller, rateNote] = cardSellerLines(product.source, product.meta);
  // Tutar ile para birimi ayrı satıra düşmez; yurt dışı fiyat yalnız " · " yerinden bölünür.
  const price = product.price
    .split(" · ")
    .map((part) => part.replace(/ /g, "\u00a0"))
    .join(" · ");
  return (
    // Kalp bağlantının kardeşidir: iç içe dokunma hedefi olmaz, ekran okuyucu ayrı okur.
    <View
      style={[
        narrow ? styles.narrow : fill ? null : large ? styles.full : styles.wide,
        // Şeritte kart yazıyla genişler; sonraki kartın kenarı yine görünür.
        narrow && large ? { width: Math.min(styles.narrow.width * fontScale, width * 0.8) } : null,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[brand, product.title, product.price, product.source, product.meta]
          .filter(Boolean)
          .join(", ")}
        onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: product.slug } })}
        style={({ pressed }) => (pressed ? styles.pressed : null)}
      >
        {product.imageUrl ? (
          <ProductImage
            source={{ uri: product.imageUrl }}
            style={styles.image}
            accessible={false}
          />
        ) : (
          // Görselsiz üründe açık mat yerine temaya uyan nötr yüzey.
          <View style={[styles.image, { backgroundColor: colors.surface }]} />
        )}
        <View style={styles.body}>
          {brand ? (
            <T variant="small" tone="secondary" numberOfLines={1} style={styles.brand}>
              {brand}
            </T>
          ) : null}
          <T variant="small" numberOfLines={2}>
            {product.title}
          </T>
          <T style={styles.price}>{price}</T>
          {seller ? (
            <T variant="small" tone="muted" numberOfLines={1}>
              {seller}
            </T>
          ) : null}
          {/* Kur notu kesilmez: tarih ve kargo/vergi bilgisi tam okunur. */}
          {rateNote ? (
            <T variant="small" tone="muted">
              {rateNote}
            </T>
          ) : null}
        </View>
      </Pressable>
      {heart ? (
        <View style={styles.corner}>
          <CardHeart productId={product.productId} title={product.title} />
        </View>
      ) : null}
    </View>
  );
}

function CardHeart({ productId, title }: { productId: number; title: string }) {
  const { colors } = useTheme();
  const { saved, known, toggle } = useSaved(productId);
  return (
    <View
      style={[styles.circle, { backgroundColor: colors.surfaceRaised, borderColor: colors.line }]}
    >
      {/* İlk okuma kalbi oynatmaz: durum bilinince bileşen yeniden kurulur. */}
      <FavoriteHeart
        key={known ? "known" : "unknown"}
        saved={saved}
        onPress={toggle}
        size={20}
        tone="neutral"
        label={saved ? `Kütüphaneden kaldır: ${title}` : `Kütüphaneye kaydet: ${title}`}
      />
    </View>
  );
}

/** Görselin sağ üstünde, nötr dolu kalp: kayıtlı ürünü kütüphaneden kaldırır (web Kaydettiklerim). */
export function SavedHeart({ title, onPress }: { title: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Kütüphaneden kaldır: ${title}`}
      accessibilityState={{ selected: true }}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.heart,
        {
          backgroundColor: pressed ? colors.surfaceHover : colors.surfaceRaised,
          borderColor: colors.line,
        },
      ]}
    >
      <Ionicons name="heart" size={20} color={colors.ink} />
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
  corner,
}: {
  products: MobileProduct[];
  /** Kartın altına ürün başına ek eylem. */
  action?: (product: MobileProduct) => ReactNode;
  /** Görselin sağ üstüne binen eylem; kartın kardeşidir, ekran okuyucu ayrı okur. */
  corner?: (product: MobileProduct) => ReactNode;
}) {
  const { large } = useTypeScale();
  return (
    <View style={styles.grid}>
      {products.map((product) =>
        action || corner ? (
          <View key={product.productId} style={[styles.cell, large && styles.full]}>
            <ProductCard product={product} fill heart={!corner} />
            {corner ? <View style={styles.corner}>{corner(product)}</View> : null}
            {action?.(product)}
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
  circle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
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
  pressed: { opacity: 0.7 },
  narrow: { width: 168 },
  wide: { width: "48%" },
  full: { width: "100%" },
  cell: { width: "48%", gap: 4 },
  rail: { gap: 10 },
  image: { width: "100%", aspectRatio: 1, borderRadius: 20, padding: 12 },
  body: { paddingTop: 6, paddingHorizontal: 2, gap: 2 },
  brand: { fontFamily: fonts.semibold },
  price: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 22 },
  corner: { position: "absolute", top: 8, right: 8 },
  heart: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 18 },
});
