import type { MobileSavedIds } from "@contract";
import { router, useFocusEffect } from "expo-router";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { showDialog } from "../ui/dialog";
import { api, errorText } from "./api";
import { useAuth } from "./auth";
import { feedback } from "./feedback";
import { SavedStore } from "./saved-store";

const Context = createContext<SavedStore | null>(null);

function createStore(): SavedStore {
  return new SavedStore(
    {
      read: async (ids) => (await api<MobileSavedIds>(`library/ids?ids=${ids.join(",")}`)).ids,
      add: async (productId) =>
        (await api<{ status: string }>("library", { method: "POST", body: { productId } })).status,
      remove: async (productId) => {
        await api(`library/${productId}`, { method: "DELETE" });
      },
    },
    {
      added: () => feedback.favoriteAdded(),
      removed: () => feedback.favoriteRemoved(),
      signInRequired: () => router.push("/login"),
      failed: (title, error) => showDialog(title, errorText(error)),
      defer: (run) => void setTimeout(run, 0),
    },
  );
}

/**
 * Bütün kartların ve ürün sayfasının ortak kayıt durumu (karar 0418). Mantık `saved-store.ts`'tedir ve
 * Node'da sınanır. Oturum sahibi hesap kimliğidir: çıkış ya da hesap değişimi durumu ve uçuştaki
 * yanıtları atar; çıkış-giriş arasında `signedIn` değişmese bile başka hesabın kalbi gösterilmez.
 */
export function SavedProvider({ children }: { children: ReactNode }) {
  const { signedIn, me } = useAuth();
  const store = useRef<SavedStore | null>(null);
  store.current ??= createStore();
  // Hesap henüz okunmadıysa (ya da okunamadıysa) oturum yine de açıktır: kalp giriş ekranına götürmez.
  // Hesap gelince sahip değişir, durum atılır ve ekrandaki ürünler yeniden okunur.
  const owner = signedIn ? `user:${me?.user.id ?? "pending"}` : null;
  useEffect(() => {
    store.current?.setOwner(owner);
  }, [owner]);
  return <Context.Provider value={store.current}>{children}</Context.Provider>;
}

function useStore(): SavedStore {
  const store = useContext(Context);
  if (!store) throw new Error("SavedProvider eksik");
  return store;
}

/** Bir ürünün kayıt durumu; ekran odağa her geldiğinde yeniden okunur. */
export function useSaved(productId: number) {
  const store = useStore();
  useSyncExternalStore(store.subscribe, store.snapshot);
  useFocusEffect(
    useCallback(() => {
      store.watch(productId);
    }, [store, productId]),
  );
  const state = store.state(productId);
  return {
    saved: state === "saved",
    /** Sunucudan okunmuş durum; `false` iken boş kalp "kayıtlı değil" demek değildir. */
    known: state === "saved" || state === "unsaved",
    toggle: () => void store.toggle(productId),
  };
}

export function useMarkSaved() {
  return useStore().mark;
}
