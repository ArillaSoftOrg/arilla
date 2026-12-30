import { describe, expect, it } from "vitest";
import { progressEvent, progressStream } from "./progress-stream.ts";

const request = (seq: string, signal?: AbortSignal) =>
  new Request(`http://x/api/sohbet/c/olaylar?ilerleme=1&seq=${seq}`, signal ? { signal } : {});

async function readEvents(response: Response, count: number): Promise<string[]> {
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const events: string[] = [];
  const decoder = new TextDecoder();
  while (events.length < count) {
    const { done, value } = await reader.read();
    if (done) break;
    const text = decoder.decode(value);
    if (text.startsWith("event:")) events.push(text);
  }
  await reader.cancel();
  return events;
}

describe("progressStream", () => {
  it("yalnız değişen anlık durumu, izlenen sıra ve kullanıcıyla yollar", async () => {
    const seen: unknown[] = [];
    const views = ["catalog", "catalog", "web"] as const;
    let call = 0;
    const response = progressStream(
      request("3"),
      { id: 7 },
      "c1",
      async (input) => {
        seen.push(input);
        return { stage: views[Math.min(call++, views.length - 1)] ?? null, opening: null };
      },
      1,
    );
    expect(await readEvents(response, 2)).toEqual([
      progressEvent(3, { stage: "catalog", opening: null }),
      progressEvent(3, { stage: "web", opening: null }),
    ]);
    expect(seen[0]).toEqual({ userId: 7, conversationId: "c1", userMessageSeq: 3 });
  });

  it("geçersiz sıra 404; kullanıcı başına ikiden fazla akış 429, kapanınca yer açılır", async () => {
    const read = async () => ({ stage: null, opening: null });
    expect(progressStream(request("0"), { id: 8 }, "c1", read).status).toBe(404);
    const first = progressStream(request("1"), { id: 8 }, "c1", read, 1);
    const second = progressStream(request("1"), { id: 8 }, "c1", read, 1);
    expect(progressStream(request("1"), { id: 8 }, "c1", read, 1).status).toBe(429);
    await first.body?.cancel();
    const third = progressStream(request("1"), { id: 8 }, "c1", read, 1);
    expect(third.status).toBe(200);
    await second.body?.cancel();
    await third.body?.cancel();
  });
});
