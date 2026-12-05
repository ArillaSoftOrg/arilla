/**
 * Plan F5 (karar 0247): tur olay akisini dinler. `true`: tur bitti (`done`). `false`: akis
 * acilamadi, koptu ya da sure doldu; cagiran mevcut yoklamaya duser (davranis degismez).
 */
export function streamTurn(
  conversationId: string,
  userMessageSeq: number,
  onStage: (stage: string) => void,
  timeoutMs = 60_000,
): Promise<boolean> {
  if (typeof EventSource === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const source = new EventSource(
      `/api/sohbet/${encodeURIComponent(conversationId)}/olaylar?seq=${userMessageSeq}`,
    );
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      source.close();
      resolve(value);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    source.addEventListener("stage", (event) => {
      try {
        const data = JSON.parse((event as MessageEvent<string>).data) as { stage?: unknown };
        if (typeof data.stage === "string") onStage(data.stage);
      } catch {
        // Bozuk olay yok sayilir.
      }
    });
    source.addEventListener("done", () => finish(true));
    // Kopma: EventSource kendisi yeniden dener; ilk hatada yoklamaya duseriz (tek yol yeter).
    source.onerror = () => finish(false);
  });
}
