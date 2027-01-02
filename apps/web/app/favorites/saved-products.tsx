"use client";

/**
 * Bir sayfadaki kartların kalp durumu: kartlar kimliklerini bildirir, sağlayıcı tek istekte sorar.
 * Misafir için istek yapılmaz; giriş penceresi yalnız kalbe basınca açılır (karar 0002).
 */
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { trackEvent } from "../lib/track-event.ts";
import { LoginGateModal } from "../login-gate-modal-client.tsx";
import { readSavedIdsAction, setSavedAction } from "./actions.ts";
import { HeartButton } from "./heart-button.tsx";
import styles from "./saved-products.module.css";

const LOOKUP_BATCH = 200;

interface SavedProducts {
  signedIn: boolean;
  saved: ReadonlySet<number>;
  known: ReadonlySet<number>;
  pending: ReadonlySet<number>;
  register: (productId: number) => void;
  toggle: (productId: number, title: string, trigger: HTMLElement | null) => void;
}

const Context = createContext<SavedProducts | null>(null);

const withId = (set: ReadonlySet<number>, id: number, present: boolean) => {
  const next = new Set(set);
  if (present) next.add(id);
  else next.delete(id);
  return next;
};

export function SavedProductsProvider({
  signedIn,
  children,
}: {
  signedIn: boolean;
  children: ReactNode;
}) {
  const [saved, setSaved] = useState<ReadonlySet<number>>(new Set());
  const [known, setKnown] = useState<ReadonlySet<number>>(new Set());
  const [pending, setPending] = useState<ReadonlySet<number>>(new Set());
  const [loginOpen, setLoginOpen] = useState(false);
  const [failure, setFailure] = useState(false);
  const asked = useRef(new Set<number>());
  const queue = useRef<number[]>([]);
  const triggerRef = useRef<HTMLElement | null>(null);

  const flush = useCallback(async () => {
    const ids = queue.current.splice(0, LOOKUP_BATCH);
    if (ids.length === 0) return;
    if (queue.current.length > 0) setTimeout(() => void flush(), 0);
    try {
      const found = await readSavedIdsAction(ids);
      if (found === null) return;
      setSaved((current) => new Set([...current, ...found]));
      setKnown((current) => new Set([...current, ...ids]));
    } catch {
      // Durum okunamadı: kalpler kapalı kalır, yeniden bağlanan kart tekrar sorar.
      for (const id of ids) asked.current.delete(id);
    }
  }, []);

  const register = useCallback(
    (productId: number) => {
      if (!signedIn || asked.current.has(productId)) return;
      asked.current.add(productId);
      queue.current.push(productId);
      // Aynı turda bağlanan kartlar tek isteğe toplanır.
      if (queue.current.length === 1) setTimeout(() => void flush(), 0);
    },
    [signedIn, flush],
  );

  const askLogin = useCallback((trigger: HTMLElement | null) => {
    triggerRef.current = trigger;
    setLoginOpen(true);
  }, []);

  const toggle = useCallback(
    (productId: number, title: string, trigger: HTMLElement | null) => {
      if (!signedIn) return askLogin(trigger);
      const next = !saved.has(productId);
      setFailure(false);
      setPending((current) => withId(current, productId, true));
      void setSavedAction(productId, next)
        .then((status) => {
          if (status === "unauthenticated") return askLogin(trigger);
          if (status !== "ok") return setFailure(true);
          setSaved((current) => withId(current, productId, next));
          trackEvent(next ? "save_item" : "remove_saved_item", {
            item_id: String(productId),
            item_name: title,
          });
        })
        .catch(() => setFailure(true))
        .finally(() => setPending((current) => withId(current, productId, false)));
    },
    [signedIn, saved, askLogin],
  );

  return (
    <Context value={{ signedIn, saved, known, pending, register, toggle }}>
      {children}
      <p role="status" className={failure ? styles.failure : styles.silent}>
        {failure ? "Kaydetme tamamlanamadı. Tekrar dener misin?" : ""}
      </p>
      {loginOpen ? (
        <LoginGateModal
          open
          onClose={() => setLoginOpen(false)}
          title="Ürünü kaydetmek için giriş yap"
          description="Girişten sonra bu sayfaya dönersin; Kaydet'e yeniden basman yeterli."
          returnFocusRef={triggerRef}
        />
      ) : null}
    </Context>
  );
}

/** Sağlayıcı yoksa hiç çizilmez; yalnız katalog ürünü kimliğiyle kullanılır. */
export function SaveHeart({ productId, title }: { productId: number; title: string }) {
  const context = useContext(Context);
  const register = context?.register;
  useEffect(() => register?.(productId), [register, productId]);
  if (!context) return null;
  const loading = context.signedIn && !context.known.has(productId);
  return (
    <HeartButton
      saved={context.saved.has(productId)}
      productTitle={title}
      disabled={loading || context.pending.has(productId)}
      onClick={() => {
        context.toggle(productId, title, document.activeElement as HTMLElement | null);
      }}
    />
  );
}
