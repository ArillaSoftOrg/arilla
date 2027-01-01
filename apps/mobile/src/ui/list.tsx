import { type ReactNode, type Ref, useState } from "react";
import { RefreshControl, type ScrollViewInstance, StyleSheet } from "react-native";
import { Loading, Notice } from "./base";
import { ScreenScroll } from "./screen";

/** Okuma ekranlarının ortak yükleme, hata, boş ve yenileme durumları. */
export function Loaded<T>({
  state,
  empty,
  scrollRef,
  children,
}: {
  state: { data: T | null; error: string | null; reload: () => Promise<void> };
  empty?: (data: T) => { title: string; description: string } | null;
  scrollRef?: Ref<ScrollViewInstance>;
  children: (data: T) => ReactNode;
}) {
  const { data, error, reload } = state;
  // Gösterge yalnız kullanıcı çekince döner: ekran açılırken açık gelirse iOS üstte boşluk bırakır.
  const [pulling, setPulling] = useState(false);
  const pull = async () => {
    setPulling(true);
    await reload();
    setPulling(false);
  };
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
    <ScreenScroll
      ref={scrollRef}
      contentStyle={styles.body}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void pull()} />}
    >
      {error ? <Notice title="Yenilenemedi" description={error} /> : null}
      {nothing ? <Notice {...nothing} /> : children(data)}
    </ScreenScroll>
  );
}

const styles = StyleSheet.create({ body: { padding: 16, gap: 20 } });
