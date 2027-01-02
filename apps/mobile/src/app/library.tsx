import type { MobileLibrary, MobileProduct } from "@contract";
import { router } from "expo-router";
import { useState } from "react";
import { api, errorText } from "../lib/api";
import { useAuth } from "../lib/auth";
import { feedback } from "../lib/feedback";
import { useMarkSaved } from "../lib/saved";
import { useLoad } from "../lib/useLoad";
import { Button, Notice, T } from "../ui/base";
import { showDialog } from "../ui/dialog";
import { Loaded } from "../ui/list";
import { ProductGrid, SavedHeart } from "../ui/products";

export default function Library() {
  const { signedIn } = useAuth();
  const markSaved = useMarkSaved();
  const state = useLoad<MobileLibrary>(signedIn ? "library" : null);
  // İlk sayfa her odakta yenilenir; sonraki sayfalar istenince eklenir.
  const [more, setMore] = useState<{ products: MobileProduct[]; cursor: string | null } | null>(
    null,
  );
  const [loadingMore, setLoadingMore] = useState(false);

  async function loadMore(cursor: string) {
    setLoadingMore(true);
    try {
      const page = await api<MobileLibrary>(`library?cursor=${encodeURIComponent(cursor)}`);
      setMore((prev) => ({
        products: [...(prev?.products ?? []), ...page.products],
        cursor: page.nextCursor,
      }));
    } catch (error) {
      showDialog("Yüklenemedi", errorText(error));
    } finally {
      setLoadingMore(false);
    }
  }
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
      markSaved(productId, false);
      feedback.favoriteRemoved();
      setMore(null);
      await state.reload();
    } catch (error) {
      showDialog("Kaldırılamadı", errorText(error));
    }
  }
  return (
    <Loaded
      state={state}
      empty={(data) =>
        data.saved.length + data.products.length === 0
          ? {
              title: "Henüz kaydettiğin ürün yok.",
              description: "İlgini çeken ürünleri kaydet, hepsine buradan ulaş.",
            }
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
              <ProductGrid
                products={data.saved}
                corner={(product) => (
                  <SavedHeart
                    title={product.title}
                    onPress={() => void remove(product.productId)}
                  />
                )}
              />
            </>
          ) : null}
          {data.products.length > 0 ? (
            <>
              <T variant="heading" accessibilityRole="header">
                Araştırmalarım
              </T>
              <ProductGrid
                products={[...data.products, ...(more?.products ?? [])]}
                action={(product) => (
                  <Button
                    label="Kaldır"
                    kind="plain"
                    onPress={() => void remove(product.productId)}
                  />
                )}
              />
              {(more ? more.cursor : data.nextCursor) ? (
                <Button
                  label="Daha fazla göster"
                  kind="secondary"
                  busy={loadingMore}
                  onPress={() => void loadMore((more ? more.cursor : data.nextCursor) as string)}
                />
              ) : null}
            </>
          ) : null}
        </>
      )}
    </Loaded>
  );
}
