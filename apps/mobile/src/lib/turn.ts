import { fetch } from "expo/fetch";
import { API_ROOT, api, apiHeaders } from "./api";

export interface TurnProgress {
  label: string;
  done: string[];
  opening: string | null;
}

export const PROGRESS_DEFAULT: TurnProgress = { label: "Düşünüyor...", done: [], opening: null };

/**
 * Olay akışı yalnız ilerleme taşır (metin taşımaz). Bağlantı koparsa son olaydan devam eder;
 * sunucu akışı reddederse (404/429) vazgeçilir, yoklama sonucu getirir.
 */
async function listen(
  id: string,
  seq: number,
  signal: AbortSignal,
  query: string,
  onEvent: (name: string, data: string) => void,
): Promise<void> {
  let lastEventId = 0;
  for (let attempt = 0; attempt < 4 && !signal.aborted; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1500));
    try {
      const after = lastEventId > 0 ? `&after=${lastEventId}` : "";
      const response = await fetch(`${API_ROOT}/chats/${id}/events?${query}seq=${seq}${after}`, {
        headers: { ...apiHeaders(), Accept: "text/event-stream" },
        signal,
      });
      const reader = response.ok ? response.body?.getReader() : null;
      if (!reader) return;
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        for (const event of events) {
          const name = /^event: (\w+)$/m.exec(event)?.[1];
          const data = /^data: (.*)$/m.exec(event)?.[1];
          const eventId = Number(/^id: (\d+)$/m.exec(event)?.[1] ?? 0);
          if (eventId > lastEventId) lastEventId = eventId;
          if (name) onEvent(name, data ?? "{}");
          if (name === "done") return;
        }
      }
    } catch {
      // Kopan bağlantı: sıradaki denemede kaldığı yerden.
    }
  }
}

/**
 * Yanıt hazır olana kadar bekler. Tur 4 saniye içinde başlamadıysa kurtarma yolu (`run`)
 * çağrılır; sunucudaki kira ikinci model çağrısını engeller.
 */
export async function waitForAnswer(
  id: string,
  seq: number,
  options: { sse: boolean; signal: AbortSignal; onProgress: (progress: TurnProgress) => void },
): Promise<"answered" | "model_error" | "timeout"> {
  const stop = new AbortController();
  options.signal.addEventListener("abort", () => stop.abort());
  let done = false;
  let failed = false;
  let wake = () => {};
  // Karar 0374: sunucu gerçek aşamayı bildiriyorsa (web ile aynı kapı) o gösterilir;
  // bildirmiyorsa olay akışındaki aşamalar adım listesi olur.
  let live = false;
  void listen(id, seq, stop.signal, "ilerleme=1&", (name, data) => {
    if (name !== "progress") return;
    const view = JSON.parse(data) as { label?: string; opening?: string | null };
    if (!view.label) return;
    live = true;
    options.onProgress({ label: view.label, done: [], opening: view.opening ?? null });
  }).catch(() => {});
  if (options.sse) {
    void listen(id, seq, stop.signal, "", (name, data) => {
      if (name === "done") {
        done = true;
        wake();
        return;
      }
      // Aşama metni yalnız sunucudan gelir (karar 0386).
      const step = JSON.parse(data) as { label?: string; done?: string[] };
      if (!live && step.label) {
        options.onProgress({ label: step.label, done: step.done ?? [], opening: null });
      }
    }).catch(() => {});
  }
  const started = Date.now();
  let ran = false;
  try {
    while (!options.signal.aborted && Date.now() - started < 90_000) {
      await new Promise<void>((resolve) => {
        wake = resolve;
        setTimeout(resolve, 1200);
      });
      if (done) return "answered";
      if (failed) return "model_error";
      const status = await api<{ state: string }>(`chats/${id}/status`).catch(() => null);
      if (status?.state === "answered") return "answered";
      if (status?.state === "pending" && !ran && Date.now() - started > 4000) {
        ran = true;
        void api<{ status: string }>(`chats/${id}/run`, { method: "POST", body: {} })
          .then((result) => {
            if (result.status !== "provider_error") return;
            failed = true;
            wake();
          })
          .catch(() => {});
      }
    }
    return "timeout";
  } finally {
    stop.abort();
  }
}
