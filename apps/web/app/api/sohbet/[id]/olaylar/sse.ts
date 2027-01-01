/**
 * Plan F5 (karar 0247): sohbet turu olay akisinin saf parcalari. Olay metni yalnizca tur olayinin
 * turu ve sayisal/sabit yukudur; mesaj metni, sorgu ya da kimlik tasinmaz.
 */
export const SSE_POLL_MS = 400;
export const SSE_HEARTBEAT_MS = 15_000;
export const SSE_MAX_MS = 60_000;
export const SSE_MAX_STREAMS_PER_USER = 2;

/** Akisa yalniz bu olay turleri ve bu yuk alanlari girer. */
const PAYLOAD_KEYS: Readonly<Record<string, readonly string[]>> = {
  stage: ["stage"],
  done: ["outcome", "route", "action"],
  clarify: [],
  results: ["count"],
  block: ["kind"],
  actions: ["count"],
  partial_error: ["stage"],
};

export function sseEvent(
  seq: number,
  kind: string,
  payload: Record<string, unknown>,
  /** Sunucunun ürettiği gösterim alanları (olay yükünden kopyalanmaz). */
  extra: Record<string, unknown> = {},
): string | null {
  const keys = PAYLOAD_KEYS[kind];
  if (!keys) return null;
  const data: Record<string, unknown> = {};
  for (const key of keys) {
    const value = payload[key];
    if (typeof value === "string" && value.length <= 40) data[key] = value;
    else if (typeof value === "number" && Number.isFinite(value)) data[key] = value;
  }
  return `id: ${seq}\nevent: ${kind}\ndata: ${JSON.stringify({ ...data, ...extra })}\n\n`;
}

export function parseLastEventId(raw: string | null): number {
  const value = Number(raw ?? "0");
  return Number.isInteger(value) && value >= 0 && value < 1_000_000 ? value : 0;
}

/** Surec ici, kullanici basina acik akis sayaci (tek web sureci; asilirsa istemci yoklamaya duser). */
export class StreamSlots {
  private readonly open = new Map<number, number>();
  constructor(private readonly max = SSE_MAX_STREAMS_PER_USER) {}
  acquire(userId: number): boolean {
    const n = this.open.get(userId) ?? 0;
    if (n >= this.max) return false;
    this.open.set(userId, n + 1);
    return true;
  }
  release(userId: number): void {
    const n = (this.open.get(userId) ?? 1) - 1;
    if (n <= 0) this.open.delete(userId);
    else this.open.set(userId, n);
  }
}
