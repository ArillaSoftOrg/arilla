import type { MobileLibrary, MobileProductDetail } from "@contract";
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { ScrollView, type ScrollViewInstance, useWindowDimensions, View } from "react-native";
import { api, errorText } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { feedback } from "../../lib/feedback";
import { useLoad } from "../../lib/useLoad";
import { Button, T } from "../../ui/base";
import { showDialog } from "../../ui/dialog";
import { FavoriteHeart } from "../../ui/favorite-heart";
import { Loaded } from "../../ui/list";
import { ProductImage } from "../../ui/media";
import { OfferHeadline, OfferSections } from "../../ui/offers";
import { PriceHistory } from "../../ui/price-history";
import { ProductRail } from "../../ui/products";
import { openWeb } from "../../ui/settings";

/**
 * Favori (kütüphaneye kaydet) kalbi. Durum kütüphane listesinden okunur; geri bildirim (ses + haptik) YALNIZ
 * başarılı durum değişikliğinde çalar: eklendi → ses + haptik, çıkarıldı → yalnız haptik, "zaten var" → sessiz eşitleme.
 */
function ProductFavorite({ productId }: { productId: number }) {
  const { signedIn } = useAuth();
  const library = useLoad<MobileLibrary>(signedIn ? "library" : null);
  const [override, setOverride] = useState<boolean | null>(null);
  const busy = useRef(false);
  const saved =
    override ?? library.data?.saved.some((item) => item.productId === productId) ?? false;

  async function toggle() {
    if (!signedIn) return router.push("/login");
    if (busy.current) return;
    busy.current = true;
    try {
      if (saved) {
        await api(`library/${productId}`, { method: "DELETE" });
        setOverride(false);
        feedback.favoriteRemoved();
      } else {
        const result = await api<{ status: string }>("library", {
          method: "POST",
          body: { productId },
        });
        setOverride(true);
        if (result.status === "saved") feedback.favoriteAdded();
      }
    } catch (error) {
      showDialog(saved ? "Kaldırılamadı" : "Kaydedilemedi", errorText(error));
    } finally {
      busy.current = false;
    }
  }

  return (
    <FavoriteHeart
      saved={saved}
      onPress={() => void toggle()}
      label={saved ? "Kütüphaneden kaldır" : "Kütüphaneye kaydet"}
    />
  );
}

export default function Product() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  // Boyut seçimi sunucudan yeniden okunur; karşılaştırma kuralı orada (karar 0033, 0405).
  const [boyut, setBoyut] = useState<string | null>(null);
  const state = useLoad<MobileProductDetail>(
    `products/${encodeURIComponent(slug)}${boyut ? `?boyut=${encodeURIComponent(boyut)}` : ""}`,
  );
  const { width } = useWindowDimensions();
  const scroll = useRef<ScrollViewInstance>(null);
  const offersY = useRef(0);
  const imageWidth = width - 32;

  return (
    <Loaded state={state} scrollRef={scroll}>
      {(data) => {
        const view = data.offerView;
        return (
          <>
            <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
              {data.images.map((uri) => (
                <ProductImage
                  key={uri}
                  source={{ uri }}
                  style={{ width: imageWidth, height: imageWidth }}
                  accessibilityLabel={data.product.title}
                />
              ))}
            </ScrollView>
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
              <View style={{ flex: 1, gap: 4 }}>
                {data.product.brand ? <T tone="muted">{data.product.brand}</T> : null}
                <T variant="heading" accessibilityRole="header">
                  {data.product.title}
                </T>
                {view ? <OfferHeadline headline={view.headline} /> : null}
              </View>
              <ProductFavorite productId={data.product.productId} />
            </View>
            {view ? (
              <OfferSections
                view={view}
                onSelectVariant={setBoyut}
                busy={state.loading}
                onOffersLayout={(y) => {
                  offersY.current = y;
                }}
                onCompare={() => scroll.current?.scrollTo({ y: offersY.current, animated: true })}
              />
            ) : (
              // Sunucu teklif görünümünü vermiyorsa kural burada yeniden kurulmaz.
              <Button label="Teklifleri web'de gör" onPress={() => openWeb(data.webPath)} />
            )}
            {data.priceHistory ? <PriceHistory history={data.priceHistory} /> : null}
            {data.alternatives.length > 0 ? (
              <View style={{ gap: 8 }}>
                <T variant="heading" accessibilityRole="header">
                  Benzer ürünler
                </T>
                <ProductRail products={data.alternatives} />
              </View>
            ) : null}
          </>
        );
      }}
    </Loaded>
  );
}
