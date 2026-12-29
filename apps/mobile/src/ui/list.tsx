import type { ReactNode } from "react";
import { RefreshControl, ScrollView, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Loading, Notice } from "./base";

/** Okuma ekranlarının ortak yükleme, hata, boş ve yenileme durumları. */
export function Loaded<T>({
  state,
  empty,
  children,
}: {
  state: { data: T | null; error: string | null; loading: boolean; reload: () => Promise<void> };
  empty?: (data: T) => { title: string; description: string } | null;
  children: (data: T) => ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { data, error, loading, reload } = state;
  if (!data) {
    return error ? (
      <Notice
        title="Yüklenemedi"
        description={error}
        action="Tekrar dene"
        onAction={() => void reload()}
      />
    ) : (
      <Loading />
    );
  }
  const nothing = empty?.(data);
  return (
    <ScrollView
      contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void reload()} />}
    >
      {error ? <Notice title="Yenilenemedi" description={error} /> : null}
      {nothing ? <Notice {...nothing} /> : children(data)}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ body: { padding: 16, gap: 20 } });
