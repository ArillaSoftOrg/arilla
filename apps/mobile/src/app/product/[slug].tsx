import type { MobileLibrary, MobileProductDetail } from "@contract";
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { api, errorText } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { openMerchant } from "../../lib/exit";
import { feedback } from "../../lib/feedback";
import { useLoad } from "../../lib/useLoad";
import { Button, T } from "../../ui/base";
import { showDialog } from "../../ui/dialog";
import { FavoriteHeart } from "../../ui/favorite-heart";
import { Loaded } from "../../ui/list";
import { ProductImage } from "../../ui/media";
import { ProductRail } from "../../ui/products";
import { useTheme } from "../../ui/theme";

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
  const state = useLoad<MobileProductDetail>(`products/${encodeURIComponent(slug)}`);
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const imageWidth = width - 32;

  return (
    <Loaded state={state}>
      {(data) => (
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
              <T variant="title">{data.product.price}</T>
            </View>
            <ProductFavorite productId={data.product.productId} />
          </View>
          <View style={{ gap: 8 }}>
            <T variant="heading" accessibilityRole="header">
              Mağazalar
            </T>
            {data.offers.length === 0 ? <T tone="muted">Şu anda satışta teklif yok.</T> : null}
            {data.offers.map((offer, index) => (
              <View
                key={offer.offerId}
                style={{
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 14,
                  padding: 12,
                  gap: 6,
                }}
              >
                <T variant="strong">{offer.merchant}</T>
                <T>
                  {offer.price}
                  {offer.inStock ? "" : " · Stokta yok"}
                </T>
                <Button
                  label="Mağazaya git"
                  // Ana yönlendirme lime (ilk stoktaki teklif), diğerleri nötr (karar 0376).
                  kind={index === data.offers.findIndex((o) => o.inStock) ? "brand" : "secondary"}
                  onPress={() => void openMerchant({ offerId: offer.offerId, surface: "compare" })}
                />
              </View>
            ))}
            <T variant="small" tone="muted">
              Bazı mağaza bağlantılarından gelir ortaklığı kazanabiliriz. Fiyat ve stok mağazada
              değişmiş olabilir.
              {data.updatedAt
                ? ` Son güncelleme: ${new Date(data.updatedAt).toLocaleDateString("tr-TR")}.`
                : ""}
            </T>
          </View>
          {data.alternatives.length > 0 ? (
            <View style={{ gap: 8 }}>
              <T variant="heading" accessibilityRole="header">
                Benzer ürünler
              </T>
              <ProductRail products={data.alternatives} />
            </View>
          ) : null}
        </>
      )}
    </Loaded>
  );
}
