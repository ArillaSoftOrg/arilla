import type { MobileLibrary, MobileProduct } from "@contract";
import { router } from "expo-router";
import { api, errorText } from "../lib/api";
import { useAuth } from "../lib/auth";
import { feedback } from "../lib/feedback";
import { useLoad } from "../lib/useLoad";
import { Button, Notice, T } from "../ui/base";
import { showDialog } from "../ui/dialog";
import { Loaded } from "../ui/list";
import { ProductGrid } from "../ui/products";

export default function Library() {
  const { signedIn } = useAuth();
  const state = useLoad<MobileLibrary>(signedIn ? "library" : null);
  if (!signedIn) {
    return (
      <Notice
        title="Kütüphanen hesabında"
        description="Kaydettiğin ürünleri görmek için giriş yap."
        action="Giriş yap"
        actionKind="brand"
        onAction={() => router.push("/login")}
      />
    );
  }
  async function remove(productId: number) {
    try {
      await api(`library/${productId}`, { method: "DELETE" });
      feedback.favoriteRemoved();
      await state.reload();
    } catch (error) {
      showDialog("Kaldırılamadı", errorText(error));
    }
  }
  const grid = (products: MobileProduct[]) => (
    <ProductGrid
      products={products}
      action={(product) => (
        <Button label="Kaldır" kind="plain" onPress={() => void remove(product.productId)} />
      )}
    />
  );
  return (
    <Loaded
      state={state}
      empty={(data) =>
        data.saved.length + data.products.length === 0
          ? { title: "Kütüphanen boş", description: "Ürün sayfasından ürün kaydedebilirsin." }
          : null
      }
    >
      {(data) => (
        <>
          {data.saved.length > 0 ? (
            <>
              <T variant="heading" accessibilityRole="header">
                Kaydettiklerim
              </T>
              {grid(data.saved)}
            </>
          ) : null}
          {data.products.length > 0 ? (
            <>
              <T variant="heading" accessibilityRole="header">
                Araştırmalarım
              </T>
              {grid(data.products)}
            </>
          ) : null}
        </>
      )}
    </Loaded>
  );
}
