import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listenProgress, PROGRESS_SILENCE_MS } from "./use-turn-progress.ts";

class FakeSource {
  static last: FakeSource;
  closed = false;
  onerror: (() => void) | null = null;
  private listener: ((event: { data: string }) => void) | null = null;
  constructor(readonly url: string) {
    FakeSource.last = this;
  }
  addEventListener(_kind: string, listener: (event: { data: string }) => void) {
    this.listener = listener;
  }
  emit(seq: number, stage: string | null) {
    this.listener?.({ data: JSON.stringify({ seq, stage }) });
  }
  close() {
    this.closed = true;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("EventSource", FakeSource);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function listen() {
  const views: (string | null)[] = [];
  const close = listenProgress("c 1", 3, (view) => views.push(view));
  return { views, close, source: FakeSource.last };
}

describe("listenProgress", () => {
  it("yalnız izlenen sırayı kabul eder; kapandıktan sonra gelen çizilmez", () => {
    const { views, close, source } = listen();
    expect(source.url).toBe("/api/sohbet/c%201/olaylar?ilerleme=1&seq=3");
    source.emit(1, "web");
    source.emit(3, "catalog");
    source.emit(3, "bilinmeyen");
    close();
    source.emit(3, "web");
    expect(views).toEqual(["catalog", null]);
    expect(source.closed).toBe(true);
  });

  it("sessizlikte özgül aşama bırakılır; art arda kopmada akış kapanır", () => {
    const { views, source } = listen();
    source.emit(3, "evaluate");
    vi.advanceTimersByTime(PROGRESS_SILENCE_MS);
    expect(views).toEqual(["evaluate", null]);
    for (let i = 0; i < 5; i++) source.onerror?.();
    expect(source.closed).toBe(true);
    source.emit(3, "web");
    expect(views.at(-1)).toBeNull();
  });
});
