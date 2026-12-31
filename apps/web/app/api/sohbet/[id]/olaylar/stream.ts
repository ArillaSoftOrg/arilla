import { latestTurnIdForUser, readTurnEvents } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import {
  parseLastEventId,
  SSE_HEARTBEAT_MS,
  SSE_MAX_MS,
  SSE_POLL_MS,
  StreamSlots,
  sseEvent,
} from "./sse.ts";

const slots = new StreamSlots();

/** Dogrulanmis kullanicinin tur olay akisi; web (cerez) ve mobil (Bearer) ayni islevi kullanir. */
export async function turnEventStream(
  request: Request,
  user: { id: number },
  id: string,
  describe?: (kind: string, payload: Record<string, unknown>) => Record<string, unknown>,
): Promise<Response> {
  const db = getDatabase();
  const url = new URL(request.url);
  // Beklenen turun kullanici mesaji sirasi: tur satiri `after()` ile biraz sonra olusabilir.
  const seqRaw = Number(url.searchParams.get("seq"));
  const userMessageSeq = Number.isInteger(seqRaw) && seqRaw >= 1 ? seqRaw : undefined;
  let turnId: string | null = null;
  for (let i = 0; i < 25 && !request.signal.aborted; i++) {
    turnId = await latestTurnIdForUser(db, { userId: user.id, conversationId: id, userMessageSeq });
    if (turnId || userMessageSeq === undefined) break;
    await new Promise((resolve) => setTimeout(resolve, SSE_POLL_MS));
  }
  if (!turnId) return new Response(null, { status: 404 });
  const streamTurnId = turnId;
  // Kullanici basina en cok iki akis: fazlasi 429, istemci yoklamaya duser.
  if (!slots.acquire(user.id)) return new Response(null, { status: 429 });

  let after = parseLastEventId(
    request.headers.get("last-event-id") ?? url.searchParams.get("after"),
  );
  const encoder = new TextEncoder();
  const started = Date.now();
  let released = false;
  const release = () => {
    if (!released) {
      released = true;
      slots.release(user.id);
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let lastBeat = Date.now();
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      send(": open\nretry: 1500\n\n");
      try {
        while (!request.signal.aborted && Date.now() - started < SSE_MAX_MS) {
          const events = await readTurnEvents(db, streamTurnId, after, 50);
          let done = false;
          for (const event of events) {
            after = event.eventSeq;
            const line = sseEvent(
              event.eventSeq,
              event.kind,
              event.payload,
              describe?.(event.kind, event.payload),
            );
            if (line) send(line);
            if (event.kind === "done") done = true;
          }
          if (done) break;
          if (Date.now() - lastBeat >= SSE_HEARTBEAT_MS) {
            send(": ping\n\n");
            lastBeat = Date.now();
          }
          await new Promise((resolve) => setTimeout(resolve, SSE_POLL_MS));
        }
      } catch (error) {
        // Yalniz sinif adi; istemci yoklamaya duser.
        console.error("[sohbet] sse failed", error instanceof Error ? error.name : "unknown");
      } finally {
        release();
        try {
          controller.close();
        } catch {
          // Istemci zaten kapatti.
        }
      }
    },
    cancel() {
      release();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      // `no-transform`: Next sikistirmasi ve ara katmanlar akisi tamponlamaz.
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    },
  });
}
