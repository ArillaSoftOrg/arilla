import type { MobileSavedIds } from "@contract";
import { router, useFocusEffect } from "expo-router";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { showDialog } from "../ui/dialog";
import { api, errorText } from "./api";
import { useAuth } from "./auth";
import { feedback } from "./feedback";

/** Tek istekte sorulan en çok ürün; adres kısa kalır (sunucu sınırı 200). */
const CHUNK = 100;

interface SavedStore {
  saved: ReadonlyMap<number, boolean>;
  watch: (productId: number) => void;
  toggle: (productId: number) => Promise<void>;
  mark: (productId: number, saved: boolean) => void;
}

const Context = createContext<SavedStore | null>(null);

/**
 * Bütün kartların ve ürün sayfasının ortak kayıt durumu (karar 0418). Ekrandaki kartların kimlikleri
 * tek istekte okunur; misafirde istek yapılmaz, kalbe basınca giriş ekranı açılır.
 */
export function SavedProvider({ children }: { children: ReactNode }) {
  const { signedIn } = useAuth();
  const [saved, setSaved] = useState<ReadonlyMap<number, boolean>>(new Map());
  const queue = useRef(new Set<number>());
  const scheduled = useRef(false);
  // Okuma sürerken yapılan değişikliği, geç gelen eski yanıt ezmez.
  const changes = useRef(new Map<number, number>());
  const busy = useRef(new Set<number>());
  const session = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: oturum değişince durum sıfırlanır.
  useEffect(() => {
    session.current += 1;
    queue.current.clear();
    changes.current.clear();
    setSaved(new Map());
  }, [signedIn]);

  const mark = useCallback((productId: number, value: boolean) => {
    changes.current.set(productId, (changes.current.get(productId) ?? 0) + 1);
    setSaved((current) => new Map(current).set(productId, value));
  }, []);

  const flush = useCallback(async () => {
    scheduled.current = false;
    const ids = [...queue.current];
    queue.current.clear();
    const owner = session.current;
    for (let start = 0; start < ids.length; start += CHUNK) {
      const chunk = ids.slice(start, start + CHUNK);
      const before = new Map(chunk.map((id) => [id, changes.current.get(id)]));
      // Okunamazsa kalp boş kalır; kaydetme sunucuda yinelemeye dayanıklıdır.
      const result = await api<MobileSavedIds>(`library/ids?ids=${chunk.join(",")}`).catch(
        () => null,
      );
      if (!result || owner !== session.current) return;
      const found = new Set(result.ids);
      setSaved((current) => {
        const next = new Map(current);
        for (const id of chunk) {
          if (changes.current.get(id) === before.get(id)) next.set(id, found.has(id));
        }
        return next;
      });
    }
  }, []);

  const watch = useCallback(
    (productId: number) => {
      if (!signedIn) return;
      queue.current.add(productId);
      if (scheduled.current) return;
      scheduled.current = true;
      setTimeout(() => void flush(), 0);
    },
    [signedIn, flush],
  );

  const toggle = useCallback(
    async (productId: number) => {
      if (!signedIn) return router.push("/login");
      if (busy.current.has(productId)) return;
      busy.current.add(productId);
      const was = saved.get(productId) ?? false;
      try {
        if (was) {
          await api(`library/${productId}`, { method: "DELETE" });
          mark(productId, false);
          feedback.favoriteRemoved();
        } else {
          const result = await api<{ status: string }>("library", {
            method: "POST",
            body: { productId },
          });
          mark(productId, true);
          if (result.status === "saved") feedback.favoriteAdded();
        }
      } catch (error) {
        showDialog(was ? "Kaldırılamadı" : "Kaydedilemedi", errorText(error));
      } finally {
        busy.current.delete(productId);
      }
    },
    [signedIn, saved, mark],
  );

  return <Context.Provider value={{ saved, watch, toggle, mark }}>{children}</Context.Provider>;
}

function useStore(): SavedStore {
  const store = useContext(Context);
  if (!store) throw new Error("SavedProvider eksik");
  return store;
}

/** Bir ürünün kayıt durumu; ekran odağa her geldiğinde yeniden okunur. */
export function useSaved(productId: number) {
  const { saved, watch, toggle } = useStore();
  useFocusEffect(
    useCallback(() => {
      watch(productId);
    }, [watch, productId]),
  );
  return {
    saved: saved.get(productId) ?? false,
    known: saved.has(productId),
    toggle: () => void toggle(productId),
  };
}

export function useMarkSaved() {
  return useStore().mark;
}
