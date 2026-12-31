import { type ProgressSnapshot, readProgress } from "@arilla/core";
import { SSE_MAX_MS, StreamSlots } from "./sse.ts";

/** Değişiklik yoksa da anlık durum bu aralıkla yinelenir: istemci sessizliği kopma sayar. */
export const PROGRESS_REPEAT_MS = 10_000;
const PROGRESS_POLL_MS = 300;

const slots = new StreamSlots();

export function progressEvent(seq: number, snapshot: ProgressSnapshot): string {
  // Olay `id`si YOK: tur olaylarının `Last-Event-ID` sırasıyla karışmaz.
  return `event: progress\ndata: ${JSON.stringify({ seq, ...snapshot })}\n\n`;
}

/**
 * Karar 0374: süren işin anlık durumu (Redis; veritabanı okunmaz). Anahtar kullanıcı kimliğini taşıdığı için
 * başkasının sohbeti okunamaz. Tur bitse de kapanmaz (sonuçlar sayfa çizilirken hesaplanır); istemci kapatır.
 */
export function progressStream(
  request: Request,
  user: { id: number },
  conversationId: string,
  read: typeof readProgress = readProgress,
  pollMs: number = PROGRESS_POLL_MS,
  /** Mobil istemci aşama metnini sunucudan alır (metinler uygulamada kopyalanmaz). */
  format: typeof progressEvent = progressEvent,
): Response {
  const seq = Number(new URL(request.url).searchParams.get("seq"));
  if (!Number.isInteger(seq) || seq < 1) return new Response(null, { status: 404 });
  if (!slots.acquire(user.id)) return new Response(null, { status: 429 });
  let released = false;
  const release = () => {
    if (!released) {
      released = true;
      slots.release(user.id);
    }
  };
  const encoder = new TextEncoder();
  const started = Date.now();
  let cancelled = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      send(": open\nretry: 1000\n\n");
      let last = "";
      let sentAt = 0;
      try {
        while (!cancelled && !request.signal.aborted && Date.now() - started < SSE_MAX_MS) {
          const snapshot = await read({
            userId: user.id,
            conversationId,
            userMessageSeq: seq,
          });
          if (cancelled) break;
          const event = format(seq, snapshot);
          if (event !== last || Date.now() - sentAt >= PROGRESS_REPEAT_MS) {
            send(event);
            last = event;
            sentAt = Date.now();
          }
          await new Promise((resolve) => setTimeout(resolve, pollMs));
        }
      } catch (error) {
        console.error(
          "[sohbet] progress stream failed",
          error instanceof Error ? error.name : "unknown",
        );
      } finally {
        release();
        try {
          controller.close();
        } catch {
          // İstemci zaten kapattı.
        }
      }
    },
    cancel() {
      cancelled = true;
      release();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    },
  });
}
