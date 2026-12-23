import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { streamTurn } from "./chat-turn-stream.ts";

/** Sahte EventSource: dinleyicileri kaydeder; testler olayları elle tetikler. */
class FakeEventSource {
  static instances: FakeEventSource[] = [];
  listeners = new Map<string, ((e: MessageEvent<string>) => void)[]>();
  onerror: (() => void) | null = null;
  closed = false;
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(kind: string, fn: (e: MessageEvent<string>) => void) {
    this.listeners.set(kind, [...(this.listeners.get(kind) ?? []), fn]);
  }
  close() {
    this.closed = true;
  }
  emit(kind: string, id: number | string, data: unknown) {
    for (const fn of this.listeners.get(kind) ?? [])
      fn({
        lastEventId: String(id),
        data: typeof data === "string" ? data : JSON.stringify(data),
      } as MessageEvent<string>);
  }
}
const g = globalThis as unknown as { EventSource?: unknown };
let saved: unknown;
beforeEach(() => {
  saved = g.EventSource;
  FakeEventSource.instances = [];
  g.EventSource = FakeEventSource;
});
afterEach(() => {
  g.EventSource = saved;
});

describe("streamTurn: mevcut davranış korunur; olay geri çağrısı isteğe bağlı", () => {
  it("onEvent verilmezse YALNIZ stage ve done dinlenir (bayrak kapalıyken birebir mevcut)", () => {
    void streamTurn("c1", 3, () => {});
    const es = FakeEventSource.instances[0] as FakeEventSource;
    expect([...es.listeners.keys()].sort()).toEqual(["done", "stage"]);
  });
  it("tek bağlantı: ek akış/yoklama açılmaz", () => {
    void streamTurn(
      "c1",
      3,
      () => {},
      60_000,
      () => {},
    );
    expect(FakeEventSource.instances).toHaveLength(1);
  });
  it("gerçek olay sırası seq ile iletilir; done akışı true ile bitirir", async () => {
    const seen: string[] = [];
    const stages: string[] = [];
    const p = streamTurn(
      "c1",
      3,
      (s) => stages.push(s),
      60_000,
      (e) => seen.push(`${e.seq}:${e.kind}`),
    );
    const es = FakeEventSource.instances[0] as FakeEventSource;
    es.emit("stage", 1, { stage: "interpreted" });
    es.emit("stage", 2, { stage: "searching" });
    es.emit("results", 3, { count: 12 });
    es.emit("done", 4, { outcome: "ok" });
    expect(await p).toBe(true);
    expect(seen).toEqual(["1:stage", "2:stage", "3:results", "4:done"]);
    expect(stages).toEqual(["interpreted", "searching"]);
    expect(es.closed).toBe(true);
  });
  it("bozuk olay ve geçersiz id yok sayılır", () => {
    const seen: string[] = [];
    void streamTurn(
      "c1",
      3,
      () => {},
      60_000,
      (e) => seen.push(e.kind),
    );
    const es = FakeEventSource.instances[0] as FakeEventSource;
    es.emit("results", 1, "{bozuk");
    es.emit("results", "x", { count: 1 });
    es.emit("results", 2, { count: 1 });
    expect(seen).toEqual(["results"]);
  });
  it("kopma: akış false ile biter (çağıran mevcut yoklamaya düşer); alınan olaylar çağıranda kalır", async () => {
    const seen: number[] = [];
    const p = streamTurn(
      "c1",
      3,
      () => {},
      60_000,
      (e) => seen.push(e.seq),
    );
    const es = FakeEventSource.instances[0] as FakeEventSource;
    es.emit("stage", 1, { stage: "searching" });
    es.onerror?.();
    expect(await p).toBe(false);
    expect(seen).toEqual([1]);
  });
  it("EventSource yoksa (SSE yok) false ve hiçbir olay", async () => {
    g.EventSource = undefined;
    let called = false;
    expect(
      await streamTurn(
        "c1",
        3,
        () => {},
        60_000,
        () => (called = true),
      ),
    ).toBe(false);
    expect(called).toBe(false);
  });
});
