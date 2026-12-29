import type { MobileLibrary } from "@contract";
import { router } from "expo-router";
import { Alert, View } from "react-native";
import { api, errorText } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useLoad } from "../../lib/useLoad";
import { Button, Notice } from "../../ui/base";
import { Loaded } from "../../ui/list";
import { ProductCard } from "../../ui/products";

export default function Library() {
  const { signedIn } = useAuth();
  const state = useLoad<MobileLibrary>(signedIn ? "library" : null);
  if (!signedIn) {
    return (
      <Notice
        title="Kütüphanen hesabında"
        description="Kaydettiğin ürünleri görmek için giriş yap."
        action="Giriş yap"
        onAction={() => router.push("/login")}
      />
    );
  }
  async function remove(productId: number) {
    try {
      await api(`library/${productId}`, { method: "DELETE" });
      await state.reload();
    } catch (error) {
      Alert.alert("Kaldırılamadı", errorText(error));
    }
  }
  return (
    <Loaded
      state={state}
      empty={(data) =>
        data.products.length === 0
          ? { title: "Kütüphanen boş", description: "Ürün sayfasından ürün kaydedebilirsin." }
          : null
      }
    >
      {(data) => (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "space-between",
            rowGap: 12,
          }}
        >
          {data.products.map((product) => (
            <View key={product.productId} style={{ width: "48%", gap: 4 }}>
              <View style={{ flexDirection: "row" }}>
                <ProductCard product={product} />
              </View>
              <Button label="Kaldır" kind="plain" onPress={() => void remove(product.productId)} />
            </View>
          ))}
        </View>
      )}
    </Loaded>
  );
}
