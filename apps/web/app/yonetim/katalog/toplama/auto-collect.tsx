"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { collectionApi, SCHEDULE_FIRST_POLL_MS, SCHEDULE_POLL_MS } from "./collection-api.ts";
import { collectionPageLoadedAsDocument, scheduledTickAllowed } from "./document-load.ts";

/** Sunucunun `schedule_start` yanıtı (karar 0220/0229/0230). */
export interface ScheduledStart {
  run: { id: number; maxRequests: number; expiresAt: string };
  queries: string[];
  maxPages: number;
  urls: string[];
}

/**
 * Bir kaynağın zamanlanmış koşu yürütücüsü. Kaynak paneli (HB toplayıcısı, Trendyol aktarımı)
 * kendini kaydeder; ortak zamanlayıcı yalnız hazır olan ve boşta duran yürütücüyü çalıştırır.
 */
export interface ScheduledExecutor {
  /** Şu an zamanlanmış koşu yürütülebilir mi (örn. Trendyol eklentisi bağlı). */
  ready(): boolean;
  /** Elle ya da zamanlanmış bir koşu sürüyor mu. */
  busy(): boolean;
  run(start: ScheduledStart): Promise<void>;
}

type Registry = Map<string, ScheduledExecutor>;

const RegistryContext = createContext<Registry | null>(null);

/**
 * Kaynak panelinin yürütücüsünü ortak zamanlayıcıya kaydeder. Yöntemler her çağrıda son
 * render'ın kapanışını kullanır (ref), böylece kayıt yalnız bir kez yapılır.
 */
export function useScheduledExecutor(source: string, executor: ScheduledExecutor): void {
  const registry = useContext(RegistryContext);
  const latest = useRef(executor);
  latest.current = executor;
  useEffect(() => {
    if (!registry) return;
    const proxy: ScheduledExecutor = {
      ready: () => latest.current.ready(),
      busy: () => latest.current.busy(),
      run: (start) => latest.current.run(start),
    };
    registry.set(source, proxy);
    return () => {
      if (registry.get(source) === proxy) registry.delete(source);
    };
  }, [registry, source]);
}

/**
 * Tek zamanlayıcı (karar 0230; 0220/0221 §B döngüsünün yerine). Bu sekme açık, görünür ve belge
 * toplama yolunda yüklenmişken sunucuya "sıradaki kaynak hangisi?" diye sorar; seçimi sunucu yapar
 * (kota, sıra, açık koşu kilidi). Aynı anda tek zamanlanmış koşu. Açık koşu otomatik SÜRDÜRÜLMEZ.
 */
export function AutoCollectProvider({
  autoEnabled,
  labels,
  children,
}: {
  autoEnabled: boolean;
  /** Kaynak kimliği → arayüz adı (durum satırı için). */
  labels: Readonly<Record<string, string>>;
  children: ReactNode;
}) {
  const registry = useMemo<Registry>(() => new Map(), []);
  const running = useRef(false);
  const [status, setStatus] = useState<string | null>(null);
  // Karar 0287: sunucu bayragi acik olsa da bu sekmede yonetici acikca baslatmadikca zamanlanmis
  // koşu kendiliginden baslamaz. Varsayilan KAPALI; sayfa her yuklendiginde sifirlanir (kalici degil).
  const [armed, setArmed] = useState(false);
  const armedRef = useRef(false);
  armedRef.current = armed;

  // biome-ignore lint/correctness/useExhaustiveDependencies: zamanlayıcı yalnız bayrakla kurulur
  useEffect(() => {
    if (!autoEnabled) return;
    let cancelled = false;
    const name = (source: string) => labels[source] ?? source;
    async function tick() {
      const executors = [...registry.entries()];
      if (
        cancelled ||
        !scheduledTickAllowed({
          autoEnabled,
          armed: armedRef.current,
          visible: document.visibilityState === "visible",
          loadedAsDocument: collectionPageLoadedAsDocument(),
          anyBusy: executors.some(([, e]) => e.busy()),
          running: running.current,
        })
      ) {
        return;
      }
      const eligible = executors.filter(([, e]) => e.ready()).map(([source]) => source);
      const overview = await collectionApi({ op: "overview", eligible }).catch(() => null);
      if (cancelled || !overview?.ok) return;
      const next: string | null = overview.data?.next ?? null;
      const checkedAt = new Date().toLocaleTimeString("tr-TR");
      if (!next) {
        setStatus(`Son yoklama ${checkedAt}: sırası gelen kaynak yok.`);
        return;
      }
      const executor = registry.get(next);
      if (!executor || running.current || executor.busy()) return;
      running.current = true;
      try {
        setStatus(`${checkedAt}: ${name(next)} için zamanlanmış koşu açılıyor.`);
        const started = await collectionApi({ op: "schedule_start", source: next }).catch(
          () => null,
        );
        if (!started?.ok) {
          setStatus(
            `${name(next)}: zamanlanmış koşu açılamadı (${started?.data?.error ?? "bağlantı hatası"}).`,
          );
          return;
        }
        const data = started.data as ScheduledStart;
        setStatus(`${name(next)}: zamanlanmış koşu #${data.run.id} sürüyor.`);
        await executor.run({
          run: {
            id: data.run.id,
            maxRequests: data.run.maxRequests,
            expiresAt: String(data.run.expiresAt),
          },
          queries: data.queries ?? [],
          maxPages: data.maxPages ?? 1,
          urls: data.urls ?? [],
        });
        setStatus(`${name(next)}: zamanlanmış koşu #${data.run.id} bitti.`);
      } catch {
        setStatus(`${name(next)}: zamanlanmış koşu beklenmeyen hatayla durdu.`);
      } finally {
        running.current = false;
      }
    }
    const first = setTimeout(tick, SCHEDULE_FIRST_POLL_MS);
    const every = setInterval(tick, SCHEDULE_POLL_MS);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(every);
    };
  }, [autoEnabled, registry]);

  return (
    <RegistryContext.Provider value={registry}>
      {autoEnabled ? (
        <div aria-live="polite">
          <p>
            Zamanlanmış toplama sunucuda açık. Bu sekmede{" "}
            <strong>varsayılan olarak kapalıdır</strong>: başlattığında, sekme açık ve görünürken
            sırası gelen kaynak etkin şablonuyla toplanır (aynı anda tek koşu). Sayfa yenilenince
            yeniden kapanır.
            {status ? ` ${status}` : ""}
          </p>
          <button type="button" aria-pressed={armed} onClick={() => setArmed((on) => !on)}>
            {armed
              ? "Zamanlanmış toplamayı bu sekmede durdur"
              : "Zamanlanmış toplamayı bu sekmede başlat"}
          </button>
        </div>
      ) : null}
      {children}
    </RegistryContext.Provider>
  );
}
