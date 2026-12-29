/**
 * Sol çekmece (karar 0348): Yeni sohbet, Trendler, Keşfet ve sunucudaki sohbetler (yeniden eskiye).
 * Liste her açılışta yenilenir; web'de açılan sohbetler de görünür.
 */
import type { MobileChatSummary } from "@contract";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { type DrawerContentComponentProps, getDrawerStatusFromState } from "expo-router/drawer";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, errorText } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Button, Sheet, T } from "./base";
import { showDialog } from "./dialog";
import { fonts, useTheme } from "./theme";

interface Page {
  page: number;
  pageCount: number;
  items: MobileChatSummary[];
}

const NAV = [
  ["index", "/", "Yeni sohbet", "create-outline"],
  ["trends", "/trends", "Trendler", "trending-up-outline"],
  ["discover", "/discover", "Keşfet", "compass-outline"],
] as const;

export function DrawerContent({ state, navigation }: DrawerContentComponentProps) {
  const { colors } = useTheme();
  const { signedIn, config } = useAuth();
  const insets = useSafeAreaInsets();
  const open = getDrawerStatusFromState(state, "closed") === "open";
  const route = state.routes[state.index];
  const activeChat =
    route?.name === "chat/[id]" ? (route.params as { id?: string } | undefined)?.id : undefined;

  const [items, setItems] = useState<MobileChatSummary[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready">("idle");
  const [error, setError] = useState<string | null>(null);
  const pages = useRef({ loaded: 1, total: 1, busy: false, generation: 0 });
  const [selected, setSelected] = useState<MobileChatSummary | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState("");

  /** Yüklenmiş sayfaların tamamını yeniden okur; silinen ya da adı değişen satır güncellenir. */
  const reload = useCallback(async () => {
    const generation = ++pages.current.generation;
    setStatus((current) => (current === "ready" ? current : "loading"));
    try {
      const results = await Promise.all(
        Array.from({ length: pages.current.loaded }, (_, i) => api<Page>(`chats?page=${i + 1}`)),
      );
      if (generation !== pages.current.generation) return;
      pages.current.total = results[0]?.pageCount ?? 1;
      setItems(unique(results.flatMap((result) => result.items)));
      setError(null);
    } catch (caught) {
      if (generation === pages.current.generation) setError(errorText(caught));
    } finally {
      if (generation === pages.current.generation) setStatus("ready");
    }
  }, []);

  useEffect(() => {
    if (signedIn) return;
    pages.current = { loaded: 1, total: 1, busy: false, generation: pages.current.generation + 1 };
    setItems([]);
    setStatus("idle");
    setSelected(null);
  }, [signedIn]);

  useEffect(() => {
    if (signedIn && open) void reload();
  }, [signedIn, open, reload]);

  async function loadMore() {
    const current = pages.current;
    if (current.busy || status !== "ready" || current.loaded >= current.total) return;
    current.busy = true;
    const generation = current.generation;
    try {
      const next = await api<Page>(`chats?page=${current.loaded + 1}`);
      if (generation !== pages.current.generation) return;
      current.loaded += 1;
      current.total = next.pageCount;
      setItems((previous) => unique([...previous, ...next.items]));
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      current.busy = false;
    }
  }

  function go(path: "/" | "/trends" | "/discover") {
    navigation.closeDrawer();
    router.navigate(path);
  }

  function openChat(id: string) {
    navigation.closeDrawer();
    router.navigate({ pathname: "/chat/[id]", params: { id } });
  }

  function closeSheet() {
    setSelected(null);
    setRenaming(false);
  }

  async function rename() {
    const target = selected;
    const next = title.trim();
    if (!target || !next) return;
    closeSheet();
    try {
      await api(`chats/${target.id}`, { method: "PATCH", body: { title: next } });
      await reload();
    } catch (caught) {
      showDialog("Adlandırılamadı", errorText(caught));
    }
  }

  function confirmDelete(target: MobileChatSummary) {
    closeSheet();
    showDialog("Sohbet silinsin mi?", `"${target.title}" kalıcı olarak silinir.`, [
      { text: "Vazgeç" },
      {
        text: "Sil",
        destructive: true,
        onPress: () => {
          api(`chats/${target.id}`, { method: "DELETE" })
            .then(() => {
              setItems((previous) => previous.filter((item) => item.id !== target.id));
              if (target.id === activeChat) router.navigate("/");
              return reload();
            })
            .catch((caught) => showDialog("Silinemedi", errorText(caught)));
        },
      },
    ]);
  }

  const manage = config?.chatManage === true;

  const header = (
    <View style={styles.top}>
      <T variant="heading" accessibilityRole="header" style={styles.brand}>
        ManiCepte
      </T>
      {NAV.map(([name, path, label, icon]) => {
        const active = route?.name === name;
        return (
          <Pressable
            key={name}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected: active }}
            onPress={() => go(path)}
            style={[styles.nav, active && { backgroundColor: colors.surfaceHover }]}
          >
            <View style={[styles.navIcon, name === "index" && { backgroundColor: colors.brand }]}>
              <Ionicons
                name={icon}
                size={21}
                color={name === "index" ? colors.onBrand : colors.ink}
              />
            </View>
            <T variant="strong">{label}</T>
          </Pressable>
        );
      })}
      <T variant="small" tone="muted" accessibilityRole="header" style={styles.section}>
        Tümü
      </T>
    </View>
  );

  const empty = !signedIn ? (
    <View style={styles.note}>
      <T tone="muted">Sohbetlerini burada görmek için giriş yap.</T>
      <Button
        label="Giriş yap"
        kind="secondary"
        onPress={() => {
          navigation.closeDrawer();
          router.push("/login");
        }}
      />
    </View>
  ) : error ? undefined : status === "ready" ? (
    <T tone="muted" style={styles.note}>
      Henüz sohbet yok.
    </T>
  ) : (
    <ActivityIndicator color={colors.ink} style={styles.note} />
  );

  return (
    <View style={[styles.flex, { paddingTop: insets.top }]}>
      <FlatList
        data={signedIn ? items : []}
        keyExtractor={(item) => item.id}
        extraData={activeChat}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={
          error && signedIn ? (
            <View style={styles.note}>
              <T tone="alert">{error}</T>
              <Button label="Tekrar dene" kind="secondary" onPress={() => void reload()} />
            </View>
          ) : undefined
        }
        onEndReached={() => void loadMore()}
        onEndReachedThreshold={0.4}
        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
        renderItem={({ item }) => {
          const active = item.id === activeChat;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityHint={
                manage ? "Yeniden adlandırmak ya da silmek için uzun bas" : undefined
              }
              accessibilityActions={
                manage ? [{ name: "longpress", label: "Seçenekler" }] : undefined
              }
              onAccessibilityAction={() => setSelected(item)}
              onPress={() => openChat(item.id)}
              onLongPress={manage ? () => setSelected(item) : undefined}
              android_ripple={{ color: colors.surfaceHover }}
              style={[styles.chat, active && { backgroundColor: colors.surfaceHover }]}
            >
              <View style={[styles.marker, active && { backgroundColor: colors.brand }]} />
              <T numberOfLines={1} style={styles.flex}>
                {item.title}
              </T>
            </Pressable>
          );
        }}
      />
      <Sheet
        visible={selected !== null}
        onClose={closeSheet}
        title={renaming ? "Yeniden adlandır" : (selected?.title ?? "")}
      >
        {renaming ? (
          <>
            <TextInput
              accessibilityLabel="Sohbet adı"
              value={title}
              onChangeText={setTitle}
              maxLength={80}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={() => void rename()}
              style={[styles.input, { borderColor: colors.lineStrong, color: colors.ink }]}
            />
            <Button label="Kaydet" disabled={!title.trim()} onPress={() => void rename()} />
            <Button label="Vazgeç" kind="plain" onPress={closeSheet} />
          </>
        ) : (
          <>
            <Button
              label="Yeniden adlandır"
              kind="secondary"
              onPress={() => {
                setTitle(selected?.title ?? "");
                setRenaming(true);
              }}
            />
            <Button
              label="Sil"
              kind="danger"
              onPress={() => {
                if (selected) confirmDelete(selected);
              }}
            />
          </>
        )}
      </Sheet>
    </View>
  );
}

/** Sayfalar arasında yeni sohbet eklenirse aynı satır iki kez gelebilir. */
function unique(items: MobileChatSummary[]): MobileChatSummary[] {
  return [...new Map(items.map((item) => [item.id, item])).values()];
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { paddingHorizontal: 12, paddingTop: 12, gap: 2 },
  brand: { paddingHorizontal: 12, paddingBottom: 12 },
  nav: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 8,
    borderRadius: 26,
  },
  navIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  section: { paddingHorizontal: 12, paddingTop: 20, paddingBottom: 6 },
  note: { paddingHorizontal: 24, paddingVertical: 12, gap: 12 },
  chat: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 12,
    paddingRight: 12,
    borderRadius: 24,
  },
  marker: { width: 4, height: 20, borderRadius: 2, marginLeft: 8 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontFamily: fonts.regular,
    fontSize: 16,
  },
});
