import { fetch } from "expo/fetch";
import { API_ROOT, api, apiHeaders } from "./api";

const STAGES: Record<string, string> = {
  interpret: "Mesajın anlaşılıyor…",
  search: "Mağazalar taranıyor…",
};

/** Olay akışı yalnız ilerleme taşır (metin taşımaz); kopsa da yoklama sonucu getirir. */
async function listen(
  id: string,
  seq: number,
  signal: AbortSignal,
  onStage: (label: string) => void,
  onDone: () => void,
): Promise<void> {
  const response = await fetch(`${API_ROOT}/chats/${id}/events?seq=${seq}`, {
    headers: { ...apiHeaders(), Accept: "text/event-stream" },
    signal,
  });
  const reader = response.ok ? response.body?.getReader() : null;
  if (!reader) return;
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split("\n\n");
    buffer = events.pop() ?? "";
    for (const event of events) {
      const name = /^event: (\w+)$/m.exec(event)?.[1];
      if (name === "done") return onDone();
      const stage = /"stage":"(\w+)"/.exec(event)?.[1];
      if (name === "stage" && stage) onStage(STAGES[stage] ?? "Yanıt hazırlanıyor…");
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
  options: { sse: boolean; signal: AbortSignal; onStage: (label: string) => void },
): Promise<"answered" | "model_error" | "timeout"> {
  const stop = new AbortController();
  options.signal.addEventListener("abort", () => stop.abort());
  let done = false;
  let failed = false;
  let wake = () => {};
  if (options.sse) {
    void listen(id, seq, stop.signal, options.onStage, () => {
      done = true;
      wake();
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
