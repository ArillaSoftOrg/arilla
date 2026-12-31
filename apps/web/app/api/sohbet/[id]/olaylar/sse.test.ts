import { describe, expect, it } from "vitest";
import { parseLastEventId, StreamSlots, sseEvent } from "./sse.ts";

describe("chat turn event stream (plan F5, decision 0247)", () => {
  it("encodes only known kinds and whitelisted, short payload fields", () => {
    expect(sseEvent(3, "stage", { stage: "interpreted", secret: "x" })).toBe(
      'id: 3\nevent: stage\ndata: {"stage":"interpreted"}\n\n',
    );
    expect(sseEvent(4, "done", { outcome: "ok", text: "kullanıcı metni" })).toBe(
      'id: 4\nevent: done\ndata: {"outcome":"ok"}\n\n',
    );
    expect(sseEvent(5, "unknown", {})).toBeNull();
    expect(sseEvent(6, "stage", { stage: "x".repeat(80) })).toBe(
      "id: 6\nevent: stage\ndata: {}\n\n",
    );
  });

  it("adds server-made display fields next to the whitelisted payload", () => {
    expect(sseEvent(7, "stage", { stage: "interpret" }, { label: "İsteğini anlıyorum" })).toBe(
      'id: 7\nevent: stage\ndata: {"stage":"interpret","label":"İsteğini anlıyorum"}\n\n',
    );
  });

  it("parses Last-Event-ID defensively", () => {
    expect(parseLastEventId("12")).toBe(12);
    expect(parseLastEventId(null)).toBe(0);
    expect(parseLastEventId("-1")).toBe(0);
    expect(parseLastEventId("abc")).toBe(0);
  });

  it("caps open streams per user and releases them", () => {
    const slots = new StreamSlots(2);
    expect(slots.acquire(1)).toBe(true);
    expect(slots.acquire(1)).toBe(true);
    expect(slots.acquire(1)).toBe(false);
    expect(slots.acquire(2)).toBe(true);
    slots.release(1);
    expect(slots.acquire(1)).toBe(true);
  });
});
