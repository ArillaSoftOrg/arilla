import type { MobileProductDetail } from "@contract";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { api, errorText } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { openMerchant } from "../../lib/exit";
import { useLoad } from "../../lib/useLoad";
import { Button, T } from "../../ui/base";
import { showDialog } from "../../ui/dialog";
import { Loaded } from "../../ui/list";
import { ProductRail } from "../../ui/products";
import { useTheme } from "../../ui/theme";

export default function Product() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const state = useLoad<MobileProductDetail>(`products/${encodeURIComponent(slug)}`);
  const { signedIn } = useAuth();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const [saved, setSaved] = useState(false);
  const imageWidth = width - 32;

  async function save(productId: number) {
    if (!signedIn) return router.push("/login");
    try {
      await api("library", { method: "POST", body: { productId } });
      setSaved(true);
    } catch (error) {
      showDialog("Kaydedilemedi", errorText(error));
    }
  }

  return (
    <Loaded state={state}>
      {(data) => (
        <>
          <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
            {data.images.map((uri) => (
              <Image
                key={uri}
                source={{ uri }}
                style={{ width: imageWidth, height: imageWidth, backgroundColor: colors.tintMist }}
                contentFit="contain"
                accessibilityLabel={data.product.title}
              />
            ))}
          </ScrollView>
          <View style={{ gap: 4 }}>
            {data.product.brand ? <T tone="muted">{data.product.brand}</T> : null}
            <T variant="heading" accessibilityRole="header">
              {data.product.title}
            </T>
            <T variant="title">{data.product.price}</T>
          </View>
          <Button
            label={saved ? "Kütüphaneye eklendi" : "Kütüphaneye kaydet"}
            kind="secondary"
            disabled={saved}
            onPress={() => void save(data.product.productId)}
          />
          <View style={{ gap: 8 }}>
            <T variant="heading" accessibilityRole="header">
              Mağazalar
            </T>
            {data.offers.length === 0 ? <T tone="muted">Şu anda satışta teklif yok.</T> : null}
            {data.offers.map((offer) => (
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
